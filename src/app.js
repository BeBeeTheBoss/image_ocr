import cors from "cors";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";

import { ocrRouter } from "./routes/ocrRoutes.js";
import { config } from "./utils/config.js";
import { logger, stream } from "./utils/logger.js";

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: "1mb" }));
  app.use(morgan("combined", { stream }));

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "ocr-api-node-js" });
  });

  app.use("/ocr", ocrRouter);

  app.use((req, res) => {
    res.status(404).json({ error: "Not found", path: req.path });
  });

  app.use((err, _req, res, _next) => {
    logger.error("Unhandled API error", { message: err.message, stack: err.stack });
    const status = err.statusCode || err.status || 500;
    res.status(status).json({ error: status === 500 ? "Internal server error" : err.message });
  });

  return app;
}

export { config };

