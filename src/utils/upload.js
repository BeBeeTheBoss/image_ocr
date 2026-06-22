import os from "node:os";
import path from "node:path";

import multer from "multer";

import { config } from "./config.js";

const allowedExtensions = new Set([".jpg", ".jpeg", ".png", ".bmp", ".tif", ".tiff", ".webp"]);

const storage = multer.diskStorage({
  destination: (_req, _file, callback) => {
    callback(null, os.tmpdir());
  },
  filename: (_req, file, callback) => {
    callback(null, `${Date.now()}-${file.originalname.replace(/[^A-Za-z0-9._-]+/g, "_")}`);
  }
});

export const upload = multer({
  storage,
  limits: {
    fileSize: config.maxUploadMb * 1024 * 1024,
    files: config.maxBatchSize
  },
  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname || "").toLowerCase();
    if (!allowedExtensions.has(extension)) {
      callback(new Error(`Unsupported image type '${extension}'.`));
      return;
    }
    callback(null, true);
  }
});

