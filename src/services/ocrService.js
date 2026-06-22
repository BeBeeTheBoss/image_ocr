import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { v4 as uuidv4 } from "uuid";

import { config } from "../utils/config.js";
import { copyOriginalUpload, ensureOutputDir, removeTempFile } from "../utils/fileStore.js";
import { logger } from "../utils/logger.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "../..");

export class OCRService {
  async processImage(file) {
    const requestId = uuidv4();
    const outputDir = ensureOutputDir(requestId);
    const originalImagePath = copyOriginalUpload(file, requestId);

    try {
      const result = await this.#runWorker({
        requestId,
        filename: file.originalname,
        imagePath: originalImagePath,
        outputDir
      });
      logger.info("OCR completed", {
        requestId,
        filename: file.originalname,
        confidence: result.confidence,
        bestPreprocessing: result.best_preprocessing
      });
      return result;
    } finally {
      removeTempFile(file.path);
    }
  }

  #runWorker({ requestId, filename, imagePath, outputDir }) {
    return new Promise((resolve, reject) => {
      const workerPath = path.resolve(projectRoot, config.ocrWorker);
      const pythonBin = path.resolve(projectRoot, config.pythonBin);
      const args = [
        workerPath,
        "--image",
        imagePath,
        "--request-id",
        requestId,
        "--filename",
        filename,
        "--output-dir",
        outputDir,
        "--langs",
        config.ocrLangs,
        "--max-image-side",
        String(config.maxImageSide),
        "--det-db-box-thresh",
        String(config.detDbBoxThresh),
        "--det-db-unclip-ratio",
        String(config.detDbUnclipRatio)
      ];

      if (config.useGpu) {
        args.push("--use-gpu");
      }

      const child = spawn(pythonBin, args, {
        cwd: projectRoot,
        env: { ...process.env, PYTHONUNBUFFERED: "1" }
      });

      let stdout = "";
      let stderr = "";
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new Error(`OCR timed out after ${config.requestTimeoutMs}ms`));
      }, config.requestTimeoutMs);

      child.stdout.on("data", (chunk) => {
        stdout += chunk.toString();
      });
      child.stderr.on("data", (chunk) => {
        stderr += chunk.toString();
      });
      child.on("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (code !== 0) {
          logger.error("OCR worker failed", { code, stderr });
          reject(new Error(stderr || `OCR worker exited with code ${code}`));
          return;
        }

        try {
          resolve(JSON.parse(stdout));
        } catch (error) {
          logger.error("OCR worker returned invalid JSON", { stdout, stderr });
          reject(error);
        }
      });
    });
  }
}

