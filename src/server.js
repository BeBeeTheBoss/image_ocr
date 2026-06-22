import { createApp } from "./app.js";
import { config } from "./utils/config.js";
import { ensureRuntimeDirectories } from "./utils/fileStore.js";
import { logger } from "./utils/logger.js";

ensureRuntimeDirectories();

const app = createApp();

app.listen(config.port, config.host, () => {
  logger.info(`OCR Node.js API running at http://${config.host}:${config.port}`);
});

