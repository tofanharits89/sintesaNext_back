import path from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";
import qrcode from "qrcode-terminal";
import wwebjs from "whatsapp-web.js";
const { Client, LocalAuth, MessageMedia } = wwebjs;
import logger from "../config/logger.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

let client = null;
let ready = false;
let authenticated = false;
let lastQr = null; // store QR text for optional UI display

function buildClient() {
  const dataPath = path.resolve(process.cwd(), ".wwebjs_auth");
  const c = new Client({
    authStrategy: new LocalAuth({ dataPath, clientId: "main" }),
    puppeteer: {
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    },
  });

  c.on("qr", (qr) => {
    lastQr = qr;
    try {
      qrcode.generate(qr, { small: true });
      logger.info("[WhatsApp] QR code generated. Scan to authenticate.");
    } catch (e) {
      logger.warn("[WhatsApp] Failed to print QR to terminal", {
        error: e?.message,
      });
    }
  });

  c.on("ready", () => {
    ready = true;
    logger.info("[WhatsApp] Client is ready");
  });

  c.on("authenticated", () => {
    authenticated = true;
    logger.info("[WhatsApp] Client authenticated");
  });

  c.on("auth_failure", (msg) => {
    authenticated = false;
    ready = false;
    logger.error("[WhatsApp] Authentication failure", { msg });
  });

  c.on("disconnected", (reason) => {
    ready = false;
    logger.warn("[WhatsApp] Client disconnected", { reason });
    c.initialize().catch((err) =>
      logger.error("[WhatsApp] Re-init failed", { err })
    );
  });

  return c;
}

export function initWhatsAppClient() {
  if (!client) {
    client = buildClient();
    client.initialize().catch((err) => {
      logger.error("[WhatsApp] Client initialization failed", { err });
    });
  }
  return client;
}

export function getWhatsAppStatus() {
  return {
    initialized: !!client,
    ready,
    authenticated,
    hasQr: !!lastQr,
  };
}

export function getLastQr() {
  return lastQr;
}

function normalizePhoneToWid(phone) {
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

async function waitUntilReady(timeoutMs = 10000, intervalMs = 500) {
  if (!client) initWhatsAppClient();
  const start = Date.now();
  while (!ready && Date.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return ready;
}

export async function sendBufferAsMedia({
  phone,
  buffer,
  mimetype,
  filename,
  caption,
}) {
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
