import fetch from "node-fetch";
import logger from "../config/logger.js";

// In-memory cache with TTL to avoid hammering external services
const CACHE: Map<string, { value: string | null; expiresAt: number }> = new Map();
const TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_CACHE_SIZE = 1000;

function normalizeIp(ip?: string | null): string | null {
  if (!ip) return null;
  // Strip IPv6 mapped IPv4 prefix ::ffff:
  if (ip.startsWith("::ffff:")) return ip.substring(7);
  // Strip brackets if any
  return ip.replace(/^\[(.*)\]$/, "$1");
}

function isPrivateIp(ip?: string | null): boolean {
  if (!ip) return true;
  // IPv6 loopback or local
  if (ip === "::1" || ip.startsWith("fe80:") || ip.startsWith("fc") || ip.startsWith("fd"))
    return true;
  // Normalize potential IPv6-mapped IPv4
  const v4 = normalizeIp(ip);
  if (!v4) return true;
  // Simple private IPv4 ranges
  return (
    v4.startsWith("10.") ||
    v4.startsWith("127.") ||
    v4.startsWith("192.168.") ||
    /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(v4)
  );
}

export function extractIpFromHeaders(
  headers: Record<string, any> = {},
  fallbackAddress?: string | null,
): string | null {
  try {
    const xfwd = (headers["x-forwarded-for"] || headers["X-Forwarded-For"]) as unknown;
    if (xfwd && typeof xfwd === "string") {
      // Header can contain a list of IPs: client, proxy1, proxy2
      const candidates = xfwd
        .split(",")
        .map((s) => normalizeIp(s.trim()))
        .filter(Boolean) as string[];
      // Prefer first public IP
      for (const ip of candidates) {
        if (!isPrivateIp(ip)) return ip;
      }
      // Otherwise return first entry
      if (candidates.length > 0) return candidates[0];
    }
    const addr = normalizeIp(fallbackAddress ?? null);
    return addr || null;
  } catch (e) {
    return normalizeIp(fallbackAddress ?? null) || null;
  }
}

function setCache(ip: string, value: string | null) {
  if (CACHE.size >= MAX_CACHE_SIZE) {
    // delete oldest entry
    const firstKey = CACHE.keys().next().value as string | undefined;
    if (firstKey) CACHE.delete(firstKey);
  }
  CACHE.set(ip, { value, expiresAt: Date.now() + TTL_MS });
}

function getCache(ip: string): string | null | null {
  const entry = CACHE.get(ip);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    CACHE.delete(ip);
    return null;
  }
  return entry.value;
}

async function lookupWithIpwhois(ip: string): Promise<string | null> {
  const url = `https://ipwho.is/${encodeURIComponent(ip)}?fields=city,region,country,country_code,success,message`;
  const resp = await fetch(url, { timeout: 5000 } as any);
  if (!resp.ok) return null;
  const data: any = await (resp as any).json().catch(() => null);
  if (!data || data.success === false) return null;
  const parts: string[] = [];
  if (data.city) parts.push(data.city);
  if (data.region) parts.push(data.region);
  if (data.country_code) parts.push(data.country_code);
  else if (data.country) parts.push(data.country);
  const text = parts.join(", ");
  return text || data.country || null;
}

async function lookupWithIpApi(ip: string): Promise<string | null> {
  const url = `http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,country,countryCode,regionName,city,message`;
  const resp = await fetch(url, { timeout: 5000 } as any);
  if (!resp.ok) return null;
  const data: any = await (resp as any).json().catch(() => null);
  if (!data || data.status !== "success") return null;
  const parts: string[] = [];
  if (data.city) parts.push(data.city);
  if (data.regionName) parts.push(data.regionName);
  if (data.countryCode) parts.push(data.countryCode);
  else if (data.country) parts.push(data.country);
  const text = parts.join(", ");
  return text || data.country || null;
}

export async function lookupIpLocation(ip?: string | null): Promise<string | null> {
  try {
    const norm = normalizeIp(ip ?? null);
    if (!norm || isPrivateIp(norm)) return null;

    const cached = getCache(norm);
    if (cached !== null) return cached;

    let result: string | null = null;
    try {
      result = await lookupWithIpwhois(norm);
    } catch (e: any) {
      logger.debug(`ipwho.is lookup failed for ${norm}: ${e?.message}`);
    }

    if (!result) {
      try {
        result = await lookupWithIpApi(norm);
      } catch (e: any) {
        logger.debug(`ip-api.com lookup failed for ${norm}: ${e?.message}`);
      }
    }

    setCache(norm, result);
    return result;
  } catch (error: any) {
    logger.error(`IP location lookup error: ${error?.message}`);
    return null;
  }
}

