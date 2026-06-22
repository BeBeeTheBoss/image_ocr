import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { config } from "../utils/config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "../..");

class HistoryRepository {
  constructor(historyPath) {
    this.historyPath = path.resolve(projectRoot, historyPath);
  }

  async save(result) {
    await fs.mkdir(path.dirname(this.historyPath), { recursive: true });
    const row = {
      request_id: result.request_id,
      filename: result.filename,
      text: result.text,
      confidence: result.confidence,
      best_preprocessing: result.best_preprocessing,
      output_dir: result.output_dir,
      created_at: new Date().toISOString()
    };
    await fs.appendFile(this.historyPath, `${JSON.stringify(row)}\n`, "utf8");
  }

  async list(limit = 20) {
    try {
      const raw = await fs.readFile(this.historyPath, "utf8");
      return raw
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line))
        .reverse()
        .slice(0, limit);
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw error;
    }
  }
}

export const historyRepository = new HistoryRepository(config.historyPath);

