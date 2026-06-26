import path from "node:path";

import winston from "winston";

import { config, projectRootPath } from "./config.js";

const logPath = path.resolve(projectRootPath, config.logsDir, "ocr-node.log");
const transports = [new winston.transports.Console({ format: winston.format.simple() })];

if (config.logToFile) {
  transports.push(new winston.transports.File({ filename: logPath, maxsize: 5_000_000, maxFiles: 5 }));
}

export const logger = winston.createLogger({
  level: config.env === "production" ? "info" : "debug",
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  transports
});

export const stream = {
  write(message) {
    logger.info(message.trim());
  }
};
