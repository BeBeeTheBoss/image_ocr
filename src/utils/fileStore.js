import fs from "node:fs";
import path from "node:path";

import { config, projectRootPath } from "./config.js";

function absoluteFromRoot(relativePath) {
  return path.resolve(projectRootPath, relativePath);
}

export function ensureRuntimeDirectories() {
  for (const dir of [config.uploadsDir, config.outputsDir, config.logsDir, path.dirname(config.historyPath)]) {
    fs.mkdirSync(absoluteFromRoot(dir), { recursive: true });
  }
}

export function ensureOutputDir(requestId) {
  const outputDir = absoluteFromRoot(path.join(config.outputsDir, requestId));
  fs.mkdirSync(outputDir, { recursive: true });
  return outputDir;
}

export function copyOriginalUpload(file, requestId) {
  const safeName = safeFilename(file.originalname || "upload.jpg");
  const requestUploadDir = absoluteFromRoot(path.join(config.uploadsDir, requestId));
  fs.mkdirSync(requestUploadDir, { recursive: true });
  const destination = path.join(requestUploadDir, safeName);
  fs.copyFileSync(file.path, destination);
  return destination;
}

export function removeTempFile(filePath) {
  if (!filePath) return;
  try {
    fs.unlinkSync(filePath);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

export function safeFilename(filename) {
  const base = path.basename(filename).replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._]+|[._]+$/g, "");
  return base || "upload.jpg";
}

export function absoluteRuntimePath(relativePath) {
  return absoluteFromRoot(relativePath);
}

