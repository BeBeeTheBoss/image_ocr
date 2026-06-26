import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { v4 as uuidv4 } from "uuid";

import { config } from "../utils/config.js";
import { cleanupOcrArtifacts, copyOriginalUpload, ensureOutputDir, removeTempFile } from "../utils/fileStore.js";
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
    } catch (error) {
      cleanupOcrArtifacts({
        output_dir: outputDir,
        original_image_path: originalImagePath
      });
      throw error;
    } finally {
      removeTempFile(file.path);
    }
  }

  #runWorker({ requestId, filename, imagePath, outputDir }) {
    return new Promise((resolve, reject) => {
      const workerPath = path.resolve(projectRoot, config.ocrWorker);
      const pythonBin = path.resolve(projectRoot, config.pythonBin);

      if (!fs.existsSync(pythonBin)) {
        reject(
          new Error(
            `Python executable not found at ${pythonBin}. Create the OCR Python venv with: python3 -m venv .venv && .venv/bin/pip install -r requirements-python.txt, then set PYTHON_BIN=.venv/bin/python in .env.`
          )
        );
        return;
      }

      if (!fs.existsSync(workerPath)) {
        reject(new Error(`OCR worker not found at ${workerPath}. Check OCR_WORKER in .env.`));
        return;
      }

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
        env: {
          ...process.env,
          PYTHONUNBUFFERED: "1",
          FLAGS_use_mkldnn: process.env.FLAGS_use_mkldnn || "false",
          FLAGS_cpu_math_library_num_threads: process.env.FLAGS_cpu_math_library_num_threads || "1",
          OMP_NUM_THREADS: process.env.OMP_NUM_THREADS || "1"
        }
      });

      let stdout = "";
      let stderr = "";
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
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
      child.on("close", (code, signal) => {
        clearTimeout(timer);
        if (timedOut) {
          logger.error("OCR worker timed out", {
            timeoutMs: config.requestTimeoutMs,
            signal,
            stderr
          });
          reject(
            new Error(
              `OCR timed out after ${config.requestTimeoutMs}ms. Increase REQUEST_TIMEOUT_MS in .env; first PaddleOCR runs can take 60-300 seconds while models load.`
            )
          );
          return;
        }
        if (code !== 0) {
          logger.error("OCR worker failed", { code, signal, stderr });
          reject(new Error(stderr || `OCR worker exited with code ${code} signal ${signal || "none"}`));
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
