import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import wwebjs from 'whatsapp-web.js';
const { Client, LocalAuth, MessageMedia } = wwebjs;
import logger from '../config/logger.js';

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

/**
 * Build and configure WhatsApp client with event handlers
 * @returns Configured WhatsApp client
 */
function buildClient(): any {
  const dataPath = path.resolve(process.cwd(), '.wwebjs_auth');
  const config: ClientConfig = {
    dataPath,
    clientId: 'main',
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  };

  const c = new Client({
    authStrategy: new LocalAuth({ 
      dataPath: config.dataPath, 
      clientId: config.clientId 
    }),
    puppeteer: {
      headless: config.headless,
      args: config.args,
    },
  });

  c.on('qr', (qr: string) => {
    lastQr = qr;
    logger.info('[WhatsApp] QR code generated. Scan to authenticate.');
  });

  c.on('ready', () => {
    ready = true;
    logger.info('[WhatsApp] Client is ready');
  });

  c.on('authenticated', () => {
    authenticated = true;
    lastQr = null; // Clear QR after successful authentication
    logger.info('[WhatsApp] Client authenticated');
  });

  c.on('auth_failure', (msg: string) => {
    authenticated = false;
    ready = false;
    logger.error('[WhatsApp] Authentication failure', { msg });
  });

  c.on('disconnected', (reason: string) => {
    ready = false;
    logger.warn('[WhatsApp] Client disconnected', { reason });
    c.initialize().catch((err: Error) => 
      logger.error('[WhatsApp] Re-init failed', { err })
    );
  });

  return c;
}

/**
 * Initialize WhatsApp client if not already initialized
 * @returns WhatsApp client instance
 */
export function initWhatsAppClient(): any {
  if (!client) {
    client = buildClient();
    client.initialize().catch((err: Error) => {
      logger.error('[WhatsApp] Client initialization failed', { err });
    });
  }
  return client;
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
  let digits = String(phone || '').replace(/[^0-9+]/g, '');
  if (!digits) return null;
  if (digits.startsWith('+')) digits = digits.slice(1);

  // If starts with 0, replace with default country code (env or 62)
  if (digits.startsWith('0')) {
    const cc = process.env.WA_DEFAULT_COUNTRY_CODE || '62';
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
  intervalMs: number = 500
): Promise<boolean> {
  if (!client) initWhatsAppClient();
  const start = Date.now();
  while (!ready && Date.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return ready;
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
      throw new Error('WhatsApp client not ready. Please scan QR and wait.');
    }
  }

  const wid = normalizePhoneToWid(phone);
  if (!wid) throw new Error('Invalid phone number');

  const base64 = buffer.toString('base64');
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
  message: string
): Promise<SendMessageResult> {
  if (!client) initWhatsAppClient();
  
  // Wait briefly for client to transition to ready after authentication
  if (!ready) {
    const ok = await waitUntilReady(10000, 500);
    if (!ok) {
      throw new Error('WhatsApp client not ready. Please scan QR and wait.');
    }
  }

  const wid = normalizePhoneToWid(phone);
  if (!wid) throw new Error('Invalid phone number');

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
      logger.info('[WhatsApp] Client destroyed successfully');
    } catch (error) {
      logger.error('[WhatsApp] Error destroying client:', error);
    } finally {
      client = null;
      ready = false;
      authenticated = false;
      lastQr = null;
    }
  }
}

export {
  type WhatsAppStatus,
  type SendMediaParams,
  type SendMessageResult,
  type ClientConfig,
};