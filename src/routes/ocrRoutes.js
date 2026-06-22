import { Router } from "express";

import { historyRepository } from "../database/historyRepository.js";
import { OCRService } from "../services/ocrService.js";
import { config } from "../utils/config.js";
import { upload } from "../utils/upload.js";

export const ocrRouter = Router();
const service = new OCRService();

ocrRouter.post("/image", upload.single("file"), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "Upload one image using multipart field name 'file'." });
    }
    const result = await service.processImage(req.file);
    await historyRepository.save(result);
    return res.json(result);
  } catch (error) {
    return next(error);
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
      try {
        const result = await service.processImage(file);
        await historyRepository.save(result);
        results.push(result);
      } catch (error) {
        errors.push({ filename: file.originalname, error: error.message });
      }
    }

    return res.json({ count: results.length, results, errors });
  } catch (error) {
    return next(error);
  }
});

ocrRouter.get("/history", async (req, res, next) => {
  try {
    const rawLimit = Number.parseInt(req.query.limit || "20", 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 200) : 20;
    const items = await historyRepository.list(limit);
    return res.json({ count: items.length, items });
  } catch (error) {
    return next(error);
  }
});

