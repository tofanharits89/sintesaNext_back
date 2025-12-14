import path from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";
import fs from "fs";
import os from "os";
import wwebjs from "whatsapp-web.js";
const { Client, LocalAuth, MessageMedia } = wwebjs;
import puppeteer from "puppeteer";
import logger from "../../../config/logger.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * WhatsApp client status interface
 */
interface WhatsAppStatus {
  initialized: boolean;
  ready: boolean;
  authenticated: boolean;
  hasQr: boolean;
}

/**
 * Parameters for sending media via WhatsApp
 */
interface SendMediaParams {
  phone: string;
  buffer: Buffer;
  mimetype: string;
  filename: string;
  caption?: string;
}

/**
 * Result of sending a WhatsApp message
 */
interface SendMessageResult {
  id: string;
  timestamp: number;
}

/**
 * WhatsApp client configuration options
 */
interface ClientConfig {
  dataPath: string;
  clientId: string;
  headless: boolean;
  args: string[];
}

let client: any = null;
let ready: boolean = false;
let authenticated: boolean = false;
let lastQr: string | null = null; // store QR text for optional UI display
let initializationStartTime: number | null = null;
let initTimeoutTimer: NodeJS.Timeout | null = null;

/**
 * Validate Puppeteer can launch a browser
 * @returns Promise<boolean> True if Puppeteer can launch browser
 */
function resolveChromeExecutable(): string | undefined {
  const envPath = process.env.PUPPETEER_EXECUTABLE_PATH;
  if (envPath && fs.existsSync(envPath)) {
    return envPath;
  }

  const candidates = [
    path.join(process.env["PROGRAMFILES"] || "", "Google", "Chrome", "Application", "chrome.exe"),
    path.join(
      process.env["PROGRAMFILES(X86)"] || "",
      "Google",
      "Chrome",
      "Application",
      "chrome.exe",
    ),
  ];

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return undefined;
}

async function validatePuppeteer(): Promise<boolean> {
  try {
    const executablePath = resolveChromeExecutable();
    const browser = await puppeteer.launch({
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
        "--disable-software-rasterizer",
        "--disable-background-networking",
        "--disable-backgrounding-occluded-windows",
        "--disable-renderer-backgrounding",
        "--no-first-run",
        "--disable-default-apps",
        "--disable-web-security",
        "--disable-features=TranslateUI",
        "--disable-ipc-flooding-protection",
        "--memory-pressure-off",
      ],
      timeout: 60000,
      ignoreDefaultArgs: ["--disable-extensions"],
      ...(executablePath ? { executablePath } : {}),
    });

    await browser.close();
    return true;
  } catch (error: any) {
    logger.error("[WhatsApp] Puppeteer validation failed", {
      error: error?.message || error?.toString(),
      stack: error?.stack,
    });
    return false;
  }
}

/**
 * Check session data integrity
 * @param dataPath - Path to session data
 * @returns Promise<boolean> True if session data appears valid
 */
async function checkSessionData(dataPath: string): Promise<boolean> {
  try {
    const sessionPath = path.join(dataPath, "session-main");

    if (!fs.existsSync(sessionPath)) {
      return true; // No session is fine, will trigger QR
    }

    // Check for critical session files
    const criticalFiles = ["Default", "IndexedDB", "Local Storage"];
    const missingFiles = criticalFiles.filter(
      (file) => !fs.existsSync(path.join(sessionPath, file)),
    );

    if (missingFiles.length > 0) {
      // Log at debug level instead of warn for cleaner output
      logger.debug("[WhatsApp] Missing critical session files", { missingFiles });
      return false;
    }

    return true;
  } catch (error: any) {
    logger.error("[WhatsApp] Session data check failed", {
      error: error?.message || error?.toString(),
    });
    return false;
  }
}

/**
 * Setup initialization timeout
 * @param timeoutMs - Timeout in milliseconds
 */
function setupInitializationTimeout(timeoutMs: number = 60000): void {
  if (initTimeoutTimer) {
    clearTimeout(initTimeoutTimer);
  }

  initTimeoutTimer = setTimeout(() => {
    if (initializationStartTime && !ready) {
      // Log at debug level for cleaner output
      logger.debug("[WhatsApp] Initialization timeout", {
        elapsedMs: Date.now() - initializationStartTime,
        hasQr: !!lastQr,
      });
    }
  }, timeoutMs);
}

/**
 * Build and configure WhatsApp client with event handlers
 * @returns Configured WhatsApp client
 */
function buildClient(): any {
  initializationStartTime = Date.now();

  const dataPath = path.resolve(process.cwd(), ".wwebjs_auth");
  const config: ClientConfig = {
    dataPath,
    clientId: "main",
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--disable-software-rasterizer",
      "--disable-background-networking",
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
      "--no-first-run",
      "--disable-default-apps",
      "--disable-web-security",
      "--disable-features=TranslateUI",
      "--disable-ipc-flooding-protection",
      "--memory-pressure-off",
    ],
  };

  const executablePath = resolveChromeExecutable();
  const c = new Client({
    authStrategy: new LocalAuth({
      dataPath: config.dataPath,
      clientId: config.clientId,
    }),
    puppeteer: {
      headless: config.headless,
      args: config.args,
      timeout: 60000,
      ignoreDefaultArgs: ["--disable-extensions"], // Fix for Windows
      slowMo: 100,
      ...(executablePath ? { executablePath } : {}),
    },
  });

  c.on("qr", (qr: string) => {
    lastQr = qr;
    logger.info("[WhatsApp] QR code generated. Scan to authenticate.");
  });

  c.on("ready", () => {
    ready = true;
    logger.info("[WhatsApp] Client is ready");

    // Clear initialization timeout
    if (initTimeoutTimer) {
      clearTimeout(initTimeoutTimer);
      initTimeoutTimer = null;
    }
  });

  c.on("authenticated", () => {
    authenticated = true;
    lastQr = null; // Clear QR after successful authentication
    logger.info("[WhatsApp] Client authenticated");
  });

  c.on("auth_failure", (msg: string) => {
    authenticated = false;
    ready = false;
    logger.error("[WhatsApp] Authentication failure", { message: msg });
  });

  c.on("disconnected", (reason: string) => {
    ready = false;
    logger.warn("[WhatsApp] Client disconnected", { reason });

    // Attempt reconnection after 5 seconds
    setTimeout(async () => {
      try {
        await c.initialize();
      } catch (err: any) {
        logger.error("[WhatsApp] Re-init failed", {
          error: err?.message || err?.toString(),
        });
      }
    }, 5000);
  });

  return c;
}

/**
 * Initialize WhatsApp client if not already initialized
 * @returns WhatsApp client instance
 */
export async function initWhatsAppClient(): Promise<any> {
  if (client) {
    return client;
  }

  try {
    logger.info("[WhatsApp] Initializing WhatsApp client...");

    // Skip Puppeteer validation if WA_SKIP_VALIDATION is set (for development)
    const skipValidation = process.env.WA_SKIP_VALIDATION === "true";
    if (!skipValidation) {
      const puppeteerValid = await validatePuppeteer();
      if (!puppeteerValid) {
        logger.warn(
          "[WhatsApp] Puppeteer validation failed - you can set WA_SKIP_VALIDATION=true to skip this check",
        );
        throw new Error("Puppeteer validation failed - cannot launch browser");
      }
    } else {
      logger.info("[WhatsApp] Skipping Puppeteer validation (WA_SKIP_VALIDATION=true)");
    }

    // Check session data
    const dataPath = path.resolve(process.cwd(), ".wwebjs_auth");
    const sessionValid = await checkSessionData(dataPath);
    // Removed verbose warning about session data issues for cleaner output

    // Build and initialize client
    client = buildClient();
    setupInitializationTimeout(60000);

    await client.initialize();
    logger.info("[WhatsApp] Client initialized successfully");
    return client;
  } catch (err: any) {
    logger.error("[WhatsApp] Client initialization failed", {
      error: err?.message || err?.toString(),
    });

    // Cleanup on failure
    if (client && typeof client.destroy === "function") {
      try {
        await client.destroy();
      } catch (destroyErr) {
        logger.warn("[WhatsApp] Error during cleanup", {
          error: (destroyErr as any)?.message || (destroyErr as any)?.toString(),
        });
      } finally {
        client = null;
      }
    } else {
      client = null;
    }

    if (initTimeoutTimer) {
      clearTimeout(initTimeoutTimer);
      initTimeoutTimer = null;
    }

    await cleanupPuppeteerProfiles();
    throw new Error(`WhatsApp client initialization failed: ${err?.message || "Unknown error"}`);
  }
}

/**
 * Get current WhatsApp client status
 * @returns WhatsApp status object
 */
export function getWhatsAppStatus(): WhatsAppStatus {
  return {
    initialized: !!client,
    ready,
    authenticated,
    hasQr: !!lastQr,
  };
}

/**
 * Get the last generated QR code
 * @returns Last QR code string or null
 */
export function getLastQr(): string | null {
  return lastQr;
}

/**
 * Normalize phone number to WhatsApp ID format
 * @param phone - Phone number to normalize
 * @returns Normalized WhatsApp ID or null if invalid
 */
function normalizePhoneToWid(phone: string | number): string | null {
  // Remove non-digits and leading +
  let digits = String(phone || "").replace(/[^0-9+]/g, "");
  if (!digits) return null;
  if (digits.startsWith("+")) digits = digits.slice(1);

  // If starts with 0, replace with default country code (env or 62)
  if (digits.startsWith("0")) {
    const cc = process.env.WA_DEFAULT_COUNTRY_CODE || "62";
    digits = cc + digits.slice(1);
  }
  return `${digits}@c.us`;
}

/**
 * Wait until WhatsApp client is ready
 * @param timeoutMs - Timeout in milliseconds
 * @param intervalMs - Check interval in milliseconds
 * @returns Promise<boolean> True if ready, false if timeout
 */
async function waitUntilReady(
  timeoutMs: number = 10000,
  intervalMs: number = 500,
): Promise<boolean> {
  if (!client) initWhatsAppClient();
  const start = Date.now();
  while (!ready && Date.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return ready;
}

async function cleanupPuppeteerProfiles(): Promise<void> {
  try {
    const tmpDir = os.tmpdir();
    const entries = await fs.promises.readdir(tmpDir, { withFileTypes: true });
    const prefix = "puppeteer_dev_chrome_profile-";

    await Promise.all(
      entries
        .filter((entry) => entry.isDirectory() && entry.name.startsWith(prefix))
        .map((entry) =>
          fs.promises.rm(path.join(tmpDir, entry.name), { recursive: true, force: true }),
        ),
    );
  } catch (error: any) {
    logger.debug("[WhatsApp] Failed to cleanup Puppeteer temp profiles", {
      error: error?.message || error?.toString(),
    });
  }
}

/**
 * Send buffer as media message via WhatsApp
 * @param params - Media sending parameters
 * @returns Promise<SendMessageResult> Message send result
 * @throws Error if client not ready or invalid phone number
 */
export async function sendBufferAsMedia(params: SendMediaParams): Promise<SendMessageResult> {
  const { phone, buffer, mimetype, filename, caption } = params;

  if (!client) initWhatsAppClient();

  // Wait briefly for client to transition to ready after authentication
  if (!ready) {
    const ok = await waitUntilReady(10000, 500);
    if (!ok) {
      throw new Error("WhatsApp client not ready. Please scan QR and wait.");
    }
  }

  const wid = normalizePhoneToWid(phone);
  if (!wid) throw new Error("Invalid phone number");

  const base64 = buffer.toString("base64");
  const media = new MessageMedia(mimetype, base64, filename);

  const result = await client.sendMessage(wid, media, { caption });
  return {
    id: result.id?._serialized || result.id,
    timestamp: result.timestamp,
  };
}

/**
 * Send text message via WhatsApp
 * @param phone - Phone number to send to
 * @param message - Text message to send
 * @returns Promise<SendMessageResult> Message send result
 * @throws Error if client not ready or invalid phone number
 */
export async function sendTextMessage(
  phone: string | number,
  message: string,
): Promise<SendMessageResult> {
  if (!client) initWhatsAppClient();

  // Wait briefly for client to transition to ready after authentication
  if (!ready) {
    const ok = await waitUntilReady(10000, 500);
    if (!ok) {
      throw new Error("WhatsApp client not ready. Please scan QR and wait.");
    }
  }

  const wid = normalizePhoneToWid(phone);
  if (!wid) throw new Error("Invalid phone number");

  const result = await client.sendMessage(wid, message);
  return {
    id: result.id?._serialized || result.id,
    timestamp: result.timestamp,
  };
}

/**
 * Destroy WhatsApp client and cleanup
 */
export async function destroyWhatsAppClient(): Promise<void> {
  if (client) {
    try {
      await client.destroy();
      logger.info("[WhatsApp] Client destroyed successfully");
    } catch (error) {
      logger.error("[WhatsApp] Error destroying client:", error);
    } finally {
      client = null;
      ready = false;
      authenticated = false;
      lastQr = null;
    }
  }
}

export { type WhatsAppStatus, type SendMediaParams, type SendMessageResult, type ClientConfig };
