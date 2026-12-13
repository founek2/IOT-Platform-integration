import { logger } from "common/logger";

/** The logger the client SDK writes to as well, see common/logger in the IOT-Platform monorepo */
export { logger };
export type Logger = typeof logger;
