import winston from "winston";
import DailyRotateFile from "winston-daily-rotate-file";
import path from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";
import fs from "fs";

const __filename = fileURLToPath(import.meta.url);
const __loggerDirname = dirname(__filename);

// Define log levels
const levels = {
  error: 0,
  warn: 1,
  info: 2,
  http: 3,
  debug: 4,
} as const;

// Define log colors
const colors = {
  error: "red",
  warn: "yellow",
  info: "green",
  http: "magenta",
  debug: "white",
} as const;

winston.addColors(colors as any);

// Define log format
const devConsoleFormat = winston.format.combine(
  winston.format.timestamp({ format: "YYYY-MM-DD HH:mm:ss:ms" }),
  winston.format.colorize({ all: true }),
  winston.format.printf((info) => `${info.timestamp} ${info.level}: ${info.message}`),
);

// Define file format (without colors)
const fileFormat = winston.format.combine(
  winston.format.timestamp({ format: "YYYY-MM-DD HH:mm:ss:ms" }),
  winston.format.printf((info) => `${info.timestamp} ${info.level}: ${info.message}`),
);

// Ensure logs directory exists
const logsDir = path.join(__loggerDirname, "../../logs");
try {
  if (!fs.existsSync(logsDir)) {
    fs.mkdirSync(logsDir, { recursive: true });
  }
} catch {
  // ignore directory creation errors; console transport will still work
}

// Define which transports the logger must use
const transports: any[] = [];

// Console transport: colorized in non-production, JSON in production
if (process.env.NODE_ENV === "production") {
  transports.push(
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.errors({ stack: true }),
        winston.format.json(),
      ),
    }),
  );
} else {
  transports.push(
    new winston.transports.Console({
      format: devConsoleFormat,
    }),
  );
}

// Error log file transport with daily rotation
transports.push(
  new DailyRotateFile({
    filename: path.join(__loggerDirname, "../../logs/error-%DATE%.log"),
    datePattern: "YYYY-MM-DD",
    zippedArchive: true,
    maxSize: "20m",
    maxFiles: "14d",
    level: "error",
    format: fileFormat,
  }),
);

// Combined log file transport with daily rotation
transports.push(
  new DailyRotateFile({
    filename: path.join(__loggerDirname, "../../logs/combined-%DATE%.log"),
    datePattern: "YYYY-MM-DD",
    zippedArchive: true,
    maxSize: "20m",
    maxFiles: "14d",
    format: fileFormat,
  }),
);

// Create the logger
const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || "info",
  levels: levels as any,
  transports,
});

// Create stream for Morgan HTTP logging
// Assign via any to avoid type friction with winston.Logger
(logger as any).stream = {
  write: (message: string) => (logger as any).http(message.trim()),
};

export default logger;

