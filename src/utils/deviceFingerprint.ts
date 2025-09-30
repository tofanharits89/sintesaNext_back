/**
 * Device Fingerprint Utility
 * 
 * Centralized device fingerprint generation and validation to prevent
 * cross-device session sharing and multi-login scenarios.
 */

import crypto from "crypto";
import { Request } from "express";
import logger from "../config/logger.js";

export interface DeviceInfo {
  ip: string;
  userAgent: string;
  fingerprint: string;
  deviceId?: string;
  timezone?: string;
  locale?: string;
  platform?: string;
  acceptLanguage?: string;
  clientHints?: string;
}

/**
 * Generate device fingerprint from request
 */
export function generateDeviceFingerprint(req: Request): DeviceInfo {
  // Get real IP address (handle proxy headers)
  const xffHeader = req.headers["x-forwarded-for"] as string | string[] | undefined;
  const xRealIp = (req.headers["x-real-ip"] as string) || "";
  const ip = Array.isArray(xffHeader)
    ? xffHeader[0]
    : typeof xffHeader === "string"
      ? xffHeader.split(",")[0].trim()
      : xRealIp || (req as any).ip || req.connection.remoteAddress || "unknown";

  const userAgent = (req.headers["user-agent"] as string) || "";
  const acceptLanguage = (req.headers["accept-language"] as string) || "";
  const clientHints = (req.headers["sec-ch-ua"] as string) || "";

  const deviceId = ((req.headers["x-device-id"] as string) || "").trim();
  const timezone = ((req.headers["x-device-timezone"] as string) || "").trim();
  const localeHeader = ((req.headers["x-device-locale"] as string) || "").trim();
  const locale = localeHeader || (acceptLanguage.split(",")[0] || "").trim();
  const platform = ((req.headers["x-device-platform"] as string) || (req.headers["sec-ch-ua-platform"] as string) || "").toString().trim();

  // Control whether IP participates in fingerprint (avoid proxy-induced churn in dev)
  const envIncludeIp = process.env.FPR_INCLUDE_IP;
  const includeIp = typeof envIncludeIp === 'string'
    ? envIncludeIp.toLowerCase() === 'true'
    : process.env.NODE_ENV === 'production';

  const fingerprintSource = [
    includeIp ? ip : '',
    userAgent,
    acceptLanguage,
    clientHints,
    locale,
    timezone,
    platform,
    deviceId
  ]
    .filter(Boolean)
    .join("|");

  const fingerprint = crypto
    .createHash("sha256")
    .update(fingerprintSource || `${ip}|${userAgent}`)
    .digest("hex")
    .slice(0, 32);

  return {
    ip,
    userAgent,
    fingerprint,
    deviceId: deviceId || undefined,
    timezone: timezone || undefined,
    locale: locale || undefined,
    platform: platform || undefined,
    acceptLanguage: acceptLanguage || undefined,
    clientHints: clientHints || undefined
  };
}

/**
 * Validate device fingerprint against stored fingerprint
 */
export function validateDeviceFingerprint(
  currentDevice: DeviceInfo,
  storedFingerprint: string,
  sessionId?: string
): { valid: boolean; reason?: string } {
  if (!storedFingerprint) {
    logger.warn("No stored device fingerprint for validation", { sessionId });
    return { valid: false, reason: "no_stored_fingerprint" };
  }

  if (currentDevice.fingerprint !== storedFingerprint) {
    logger.warn("Device fingerprint mismatch detected", {
      sessionId,
      expected: storedFingerprint,
      current: currentDevice.fingerprint,
      ip: currentDevice.ip,
      userAgent: currentDevice.userAgent.substring(0, 100)
    });
    return { valid: false, reason: "fingerprint_mismatch" };
  }

  return { valid: true };
}

/**
 * Check if device fingerprint has changed significantly
 * (for cases where we want to allow minor changes but block major ones)
 */
export function isDeviceFingerprintSimilar(
  current: string,
  stored: string,
  threshold: number = 0.8
): boolean {
  if (!current || !stored) return false;
  if (current === stored) return true;

  // Simple similarity check based on common characters
  const commonChars = current
    .split("")
    .filter(char => stored.includes(char)).length;
  
  const similarity = commonChars / Math.max(current.length, stored.length);
  return similarity >= threshold;
}

/**
 * Generate cache key suffix from device fingerprint
 */
export function getDeviceCacheKeySuffix(fingerprint: string): string {
  return fingerprint ? `:${fingerprint.slice(0, 8)}` : "";
}

/**
 * Sanitize device info for logging (remove sensitive data)
 */
export function sanitizeDeviceInfoForLogging(device: DeviceInfo): object {
  return {
    ip: device.ip.replace(/\d+$/, "***"), // Mask last octet of IP
    userAgent: device.userAgent.substring(0, 100), // Truncate user agent
    fingerprint: device.fingerprint.slice(0, 8) + "...", // Show only first 8 chars
    deviceId: device.deviceId ? `${device.deviceId.slice(0, 6)}***` : undefined,
    timezone: device.timezone,
    locale: device.locale,
    platform: device.platform
  };
}