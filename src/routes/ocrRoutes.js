import { Router } from "express";

import { OCRService } from "../services/ocrService.js";
import { config } from "../utils/config.js";
import { cleanupOcrArtifacts } from "../utils/fileStore.js";
import { upload } from "../utils/upload.js";

export const ocrRouter = Router();
const service = new OCRService();

ocrRouter.post("/image", upload.single("file"), async (req, res, next) => {
  let result;
  try {
    if (!req.file) {
      return res.status(400).json({ error: "Upload one image using multipart field name 'file'." });
    }
    result = await service.processImage(req.file);
    return res.json({ text: result.text || "" });
  } catch (error) {
    return next(error);
  } finally {
    cleanupOcrArtifacts(result);
  }
});

ocrRouter.post("/batch", upload.array("files", config.maxBatchSize), async (req, res, next) => {
  try {
    const files = req.files || [];
    if (!files.length) {
      return res.status(400).json({ error: "Upload images using multipart field name 'files'." });
    }

    const results = [];
    const errors = [];
    for (const file of files) {
      let result;
      try {
        result = await service.processImage(file);
        results.push(result);
      } catch (error) {
        errors.push({ filename: file.originalname, error: error.message });
      } finally {
        cleanupOcrArtifacts(result);
      }
    }

    if (errors.length) {
      return res.status(results.length ? 207 : 500).json({
        count: results.length,
        text: results.map((result) => result.text || "").join("\n\n"),
        errors
      });
    }

    return res.json({ text: results.map((result) => result.text || "").join("\n\n") });
  } catch (error) {
    return next(error);
  }
});
