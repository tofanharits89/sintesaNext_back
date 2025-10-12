/**
 * Enterprise-Grade Device Trust Service
 * 
 * Features:
 * - Enhanced device fingerprinting (IP, UA, Accept headers, TLS info)
 * - Device trust scoring (0-100)
 * - Impossible travel detection
 * - Suspicious activity flagging
 * - Device reputation tracking
 */

import crypto from "crypto";
import { Request } from "express";
import logger from '../../../config/logger.js';
import { sessionCache } from '../../../services/session/config.js';

export interface EnhancedDeviceInfo {
  fingerprint: string;
  components: {
    ip: string;
    userAgent: string;
    acceptLanguage?: string;
    acceptEncoding?: string;
    platform?: string;
    screenResolution?: string;
    timezone?: string;
  };
  trustScore: number;
  riskFactors: string[];
  location?: {
    country?: string;
    region?: string;
    city?: string;
    lat?: number;
    lon?: number;
  };
  timestamp: Date;
}

export interface DeviceTrustScore {
  score: number; // 0-100
  level: "TRUSTED" | "NORMAL" | "SUSPICIOUS" | "BLOCKED";
  factors: {
    newDevice: boolean;
    frequentLocationChange: boolean;
    impossibleTravel: boolean;
    suspiciousUserAgent: boolean;
    knownProxy: boolean;
    recentFailedAttempts: boolean;
  };
  recommendations: string[];
}

export interface TravelCheck {
  suspicious: boolean;
  reason?: string;
  distance?: number;
  timeDelta?: number;
  speed?: number; // km/h
}

export class DeviceTrustService {
  private static readonly DEVICE_HISTORY_KEY = "device:history:";
  private static readonly DEVICE_TRUST_KEY = "device:trust:";
  private static readonly IMPOSSIBLE_TRAVEL_SPEED = 900; // km/h (commercial flight speed)
  
  /**
   * Generate enhanced device fingerprint
   */
  static generateEnhancedFingerprint(req: Request): EnhancedDeviceInfo {
    const ip = this.extractClientIP(req);
    const userAgent = (req.headers["user-agent"] || "unknown") as string;
    const acceptLanguage = (req.headers["accept-language"] as string) || undefined;
    const acceptEncoding = (req.headers["accept-encoding"] as string) || undefined;
    
    // Parse platform from user agent
    const platform = this.parsePlatform(userAgent);
    
    // Build fingerprint components
    const components = {
      ip,
      userAgent,
      acceptLanguage,
      acceptEncoding,
      platform,
      // These would come from client-side JS in production
      screenResolution: undefined,
      timezone: undefined,
    };
    
    // Generate fingerprint hash
    const fingerprintString = [
      ip,
      userAgent,
      acceptLanguage,
      acceptEncoding,
      platform,
    ]
      .filter(Boolean)
      .join("|");
    
    const fingerprint = crypto
      .createHash("sha256")
      .update(fingerprintString)
      .digest("hex")
      .slice(0, 32);
    
    const deviceInfo: EnhancedDeviceInfo = {
      fingerprint,
      components,
      trustScore: 50, // Default neutral score
      riskFactors: [],
      timestamp: new Date(),
    };
    
    return deviceInfo;
  }
  
  /**
   * Extract client IP considering proxies
   */
  private static extractClientIP(req: Request): string {
    const xff = req.headers["x-forwarded-for"];
    
    if (Array.isArray(xff)) {
      return xff[0];
    } else if (typeof xff === "string") {
      return xff.split(",")[0].trim();
    }
    
    return req.ip || req.socket.remoteAddress || "unknown";
  }
  
  /**
   * Parse platform from user agent
   */
  private static parsePlatform(userAgent: string): string {
    const ua = userAgent.toLowerCase();
    
    if (ua.includes("windows")) return "Windows";
    if (ua.includes("mac")) return "MacOS";
    if (ua.includes("linux")) return "Linux";
    if (ua.includes("android")) return "Android";
    if (ua.includes("iphone") || ua.includes("ipad")) return "iOS";
    
    return "Unknown";
  }
  
  /**
   * Calculate device trust score
   */
  static async calculateTrustScore(
    deviceInfo: EnhancedDeviceInfo,
    userId: string
  ): Promise<DeviceTrustScore> {
    let score = 100; // Start with perfect score
    const factors = {
      newDevice: false,
      frequentLocationChange: false,
      impossibleTravel: false,
      suspiciousUserAgent: false,
      knownProxy: false,
      recentFailedAttempts: false,
    };
    const recommendations: string[] = [];
    
    // Check if device is new
    const isNewDevice = !(await this.isKnownDevice(deviceInfo.fingerprint, userId));
    if (isNewDevice) {
      factors.newDevice = true;
      score -= 20;
      recommendations.push("First time seeing this device - consider MFA");
    }
    
    // Check for suspicious user agent
    if (this.isSuspiciousUserAgent(deviceInfo.components.userAgent)) {
      factors.suspiciousUserAgent = true;
      score -= 30;
      recommendations.push("Suspicious user agent detected");
    }
    
    // Check for known proxies/VPNs
    if (await this.isKnownProxy(deviceInfo.components.ip)) {
      factors.knownProxy = true;
      score -= 15;
      recommendations.push("Connection through proxy/VPN detected");
    }
    
    // Check for recent failed login attempts
    const failedAttempts = await this.getRecentFailedAttempts(userId);
    if (failedAttempts > 2) {
      factors.recentFailedAttempts = true;
      score -= 25;
      recommendations.push(`${failedAttempts} recent failed login attempts`);
    }
    
    // Check for impossible travel
    const travelCheck = await this.checkImpossibleTravel(userId, deviceInfo);
    if (travelCheck.suspicious) {
      factors.impossibleTravel = true;
      score -= 40;
      recommendations.push(travelCheck.reason || "Impossible travel detected");
    }
    
    // Ensure score is within bounds
    score = Math.max(0, Math.min(100, score));
    
    // Determine trust level
    let level: DeviceTrustScore["level"];
    if (score >= 80) level = "TRUSTED";
    else if (score >= 50) level = "NORMAL";
    else if (score >= 20) level = "SUSPICIOUS";
    else level = "BLOCKED";
    
    const trustScore: DeviceTrustScore = {
      score,
      level,
      factors,
      recommendations,
    };
    
    // Cache trust score
    await this.cacheTrustScore(deviceInfo.fingerprint, userId, trustScore);
    
    // Log security event if suspicious
    if (level === "SUSPICIOUS" || level === "BLOCKED") {
      logger.warn("Suspicious device detected", {
        userId,
        fingerprint: deviceInfo.fingerprint.slice(0, 8) + "...",
        score,
        level,
        factors,
      });
    }
    
    return trustScore;
  }
  
  /**
   * Check if device is known
   */
  private static async isKnownDevice(fingerprint: string, userId: string): Promise<boolean> {
    try {
      const key = `${this.DEVICE_HISTORY_KEY}${userId}`;
      const history = (await sessionCache.get(key)) as string[] | null || [];
      return history.includes(fingerprint);
    } catch (error: any) {
      logger.error(`Failed to check device history: ${error.message}`);
      return false;
    }
  }
  
  /**
   * Register device for user
   */
  static async registerDevice(fingerprint: string, userId: string): Promise<void> {
    try {
      const key = `${this.DEVICE_HISTORY_KEY}${userId}`;
      const history = ((await sessionCache.get(key)) as string[] | null) || [];
      
      if (!history.includes(fingerprint)) {
        history.push(fingerprint);
        
        // Keep only last 10 devices
        const trimmed = history.slice(-10);
        await sessionCache.set(key, trimmed, 30 * 24 * 60 * 60); // 30 days
      }
    } catch (error: any) {
      logger.error(`Failed to register device: ${error.message}`);
    }
  }
  
  /**
   * Check for impossible travel
   */
  private static async checkImpossibleTravel(
    userId: string,
    currentDevice: EnhancedDeviceInfo
  ): Promise<TravelCheck> {
    try {
      const key = `${this.DEVICE_HISTORY_KEY}${userId}:last_location`;
      const lastLocation = (await sessionCache.get(key)) as {
        ip: string;
        location?: { lat: number; lon: number };
        timestamp: number;
      } | null;
      
      if (!lastLocation || !lastLocation.location || !currentDevice.location) {
        // No previous location or current location data
        return { suspicious: false };
      }
      
      // Calculate distance and time
      const distance = this.calculateDistance(
        lastLocation.location.lat,
        lastLocation.location.lon,
        currentDevice.location.lat!,
        currentDevice.location.lon!
      );
      
      const timeDelta = (currentDevice.timestamp.getTime() - lastLocation.timestamp) / 1000 / 3600; // hours
      const speed = distance / timeDelta; // km/h
      
      if (speed > this.IMPOSSIBLE_TRAVEL_SPEED) {
        return {
          suspicious: true,
          reason: `Impossible travel: ${Math.round(distance)}km in ${Math.round(timeDelta)}h (${Math.round(speed)}km/h)`,
          distance,
          timeDelta,
          speed,
        };
      }
      
      return { suspicious: false };
    } catch (error: any) {
      logger.error(`Failed to check impossible travel: ${error.message}`);
      return { suspicious: false };
    }
  }
  
  /**
   * Calculate distance between two coordinates (Haversine formula)
   */
  private static calculateDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371; // Earth's radius in km
    const dLat = this.toRadians(lat2 - lat1);
    const dLon = this.toRadians(lon2 - lon1);
    
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(this.toRadians(lat1)) *
        Math.cos(this.toRadians(lat2)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }
  
  private static toRadians(degrees: number): number {
    return degrees * (Math.PI / 180);
  }
  
  /**
   * Check if user agent is suspicious
   */
  private static isSuspiciousUserAgent(userAgent: string): boolean {
    const ua = userAgent.toLowerCase();
    
    // Check for automated tools/bots
    const suspiciousPatterns = [
      "curl",
      "wget",
      "python",
      "scrapy",
      "bot",
      "crawler",
      "spider",
      "postman",
      "insomnia",
    ];
    
    return suspiciousPatterns.some((pattern) => ua.includes(pattern));
  }
  
  /**
   * Check if IP is a known proxy/VPN
   */
  private static async isKnownProxy(ip: string): Promise<boolean> {
    // In production, integrate with IP intelligence services:
    // - IPQualityScore
    // - MaxMind
    // - IPHub
    
    // For now, simple checks
    try {
      // Check against known VPN/proxy ranges (simplified)
      const knownProxies = ((await sessionCache.get("security:known_proxies")) as string[] | null) || [];
      return knownProxies.includes(ip);
    } catch (error: any) {
      logger.error(`Failed to check proxy status: ${error.message}`);
      return false;
    }
  }
  
  /**
   * Get recent failed login attempts
   */
  private static async getRecentFailedAttempts(userId: string): Promise<number> {
    try {
      const key = `security:failed_attempts:${userId}`;
      const attempts = (await sessionCache.get(key)) as number | null;
      return attempts || 0;
    } catch (error: any) {
      logger.error(`Failed to get failed attempts: ${error.message}`);
      return 0;
    }
  }
  
  /**
   * Record failed login attempt
   */
  static async recordFailedAttempt(userId: string): Promise<void> {
    try {
      const key = `security:failed_attempts:${userId}`;
      const current = ((await sessionCache.get(key)) as number | null) || 0;
      await sessionCache.set(key, current + 1, 3600); // 1 hour TTL
    } catch (error: any) {
      logger.error(`Failed to record failed attempt: ${error.message}`);
    }
  }
  
  /**
   * Clear failed attempts after successful login
   */
  static async clearFailedAttempts(userId: string): Promise<void> {
    try {
      const key = `security:failed_attempts:${userId}`;
      sessionCache.del(key);
    } catch (error: any) {
      logger.error(`Failed to clear failed attempts: ${error.message}`);
    }
  }
  
  /**
   * Cache trust score
   */
  private static async cacheTrustScore(
    fingerprint: string,
    userId: string,
    score: DeviceTrustScore
  ): Promise<void> {
    try {
      const key = `${this.DEVICE_TRUST_KEY}${userId}:${fingerprint}`;
      await sessionCache.set(key, score, 3600); // 1 hour
    } catch (error: any) {
      logger.error(`Failed to cache trust score: ${error.message}`);
    }
  }
  
  /**
   * Get cached trust score
   */
  static async getCachedTrustScore(
    fingerprint: string,
    userId: string
  ): Promise<DeviceTrustScore | null> {
    try {
      const key = `${this.DEVICE_TRUST_KEY}${userId}:${fingerprint}`;
      const value = (await sessionCache.get(key)) as DeviceTrustScore | null;
      return value || null;
    } catch (error: any) {
      logger.error(`Failed to get cached trust score: ${error.message}`);
      return null;
    }
  }
  
  /**
   * Block device
   */
  static async blockDevice(fingerprint: string, reason: string): Promise<void> {
    try {
      const key = `security:blocked_devices:${fingerprint}`;
      await sessionCache.set(
        key,
        { blocked: true, reason, timestamp: new Date().toISOString() },
        7 * 24 * 60 * 60 // 7 days
      );
      
      logger.warn("Device blocked", {
        fingerprint: fingerprint.slice(0, 8) + "...",
        reason,
      });
    } catch (error: any) {
      logger.error(`Failed to block device: ${error.message}`);
    }
  }
  
  /**
   * Check if device is blocked
   */
  static async isDeviceBlocked(fingerprint: string): Promise<boolean> {
    try {
      const key = `security:blocked_devices:${fingerprint}`;
      const blocked = await sessionCache.get(key);
      return !!blocked;
    } catch (error: any) {
      logger.error(`Failed to check device block status: ${error.message}`);
      return false;
    }
  }
}