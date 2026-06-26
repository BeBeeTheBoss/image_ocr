import path from "node:path";
import { fileURLToPath } from "node:url";

import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "../..");

dotenv.config({ path: path.resolve(projectRoot, ".env") });

function intFromEnv(name, fallback) {
  const value = Number.parseInt(process.env[name] || "", 10);
  return Number.isFinite(value) ? value : fallback;
}

function floatFromEnv(name, fallback) {
  const value = Number.parseFloat(process.env[name] || "");
  return Number.isFinite(value) ? value : fallback;
}

function boolFromEnv(name, fallback) {
  const value = process.env[name];
  if (value === undefined) return fallback;
  return ["1", "true", "yes", "on"].includes(value.toLowerCase());
}

export const config = {
  env: process.env.NODE_ENV || "development",
  host: process.env.HOST || "127.0.0.1",
  port: intFromEnv("PORT", 8001),
  uploadsDir: process.env.UPLOADS_DIR || "uploads",
  outputsDir: process.env.OUTPUTS_DIR || "outputs",
  logsDir: process.env.LOGS_DIR || "logs",
  logToFile: boolFromEnv("LOG_TO_FILE", false),
  cleanupOcrFilesAfterResponse: boolFromEnv("CLEANUP_OCR_FILES_AFTER_RESPONSE", true),
  maxUploadMb: intFromEnv("MAX_UPLOAD_MB", 20),
  maxBatchSize: intFromEnv("MAX_BATCH_SIZE", 20),
  requestTimeoutMs: intFromEnv("REQUEST_TIMEOUT_MS", 300000),
  pythonBin: process.env.PYTHON_BIN || ".venv/bin/python",
  ocrWorker: process.env.OCR_WORKER || "python/ocr_worker.py",
  ocrLangs: process.env.OCR_LANGS || "en,my",
  useGpu: boolFromEnv("USE_GPU", false),
  maxImageSide: intFromEnv("MAX_IMAGE_SIDE", 2200),
  detDbBoxThresh: floatFromEnv("DET_DB_BOX_THRESH", 0.4),
  detDbUnclipRatio: floatFromEnv("DET_DB_UNCLIP_RATIO", 1.8)
};

export const projectRootPath = projectRoot;
