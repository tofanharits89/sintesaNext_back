/**
 * JWT Secret Rotation Service
 * 
 * Enterprise-grade secret management with versioning and rotation support.
 * Prepares for integration with AWS Secrets Manager, Azure Key Vault, or HashiCorp Vault.
 */

import crypto from "crypto";
import logger from "../config/logger.js";
import { sessionCache } from "./redisCache.js";

interface SecretVersion {
  version: number;
  secret: string;
  createdAt: Date;
  expiresAt?: Date;
  isActive: boolean;
  algorithm: "HS256" | "RS256";
}

interface SecretRotationConfig {
  rotationIntervalDays: number;
  gracePeriodDays: number;
  maxVersions: number;
}

export class SecretRotationService {
  private static readonly CACHE_KEY = "jwt:secrets";
  private static readonly CONFIG_KEY = "jwt:rotation:config";
  private static readonly LAST_ROTATION_KEY = "jwt:rotation:last";

  private static config: SecretRotationConfig = {
    rotationIntervalDays: Number(process.env.JWT_ROTATION_INTERVAL_DAYS) || 30,
    gracePeriodDays: Number(process.env.JWT_GRACE_PERIOD_DAYS) || 7,
    maxVersions: Number(process.env.JWT_MAX_VERSIONS) || 5,
  };

  /**
   * Initialize secret rotation system
   */
  static async initialize(): Promise<void> {
    try {
      const secrets = await this.getSecrets();
      
      if (!secrets || secrets.length === 0) {
        // First time setup - create initial secret version
        await this.createInitialSecret();
        logger.info("Secret rotation initialized with initial version");
      } else {
        logger.info(`Secret rotation loaded with ${secrets.length} versions`);
      }

      // Check if rotation is needed
      await this.checkAndRotate();
    } catch (error: any) {
      logger.error(`Failed to initialize secret rotation: ${error.message}`);
      throw error;
    }
  }

  /**
   * Get all secret versions
   */
  private static async getSecrets(): Promise<SecretVersion[]> {
    try {
      const cached = (await sessionCache.get(this.CACHE_KEY)) as SecretVersion[] | null;
      if (cached) return cached;

      // In production, this would fetch from vault
      // For now, fallback to environment with versioning
      const currentSecret = process.env.JWT_SECRET;
      const currentRefreshSecret = process.env.JWT_REFRESH_SECRET;

      if (!currentSecret) {
        return [];
      }

      const secrets: SecretVersion[] = [
        {
          version: 1,
          secret: currentSecret,
          createdAt: new Date(),
          isActive: true,
          algorithm: "HS256",
        },
      ];

      // Cache for 1 hour
      await sessionCache.set(this.CACHE_KEY, secrets, 3600);
      return secrets;
    } catch (error: any) {
      logger.error(`Failed to get secrets: ${error.message}`);
      return [];
    }
  }

  /**
   * Get the current active secret
   */
  static async getCurrentSecret(): Promise<SecretVersion | null> {
    try {
      const secrets = await this.getSecrets();
      return secrets.find((s) => s.isActive) || null;
    } catch (error: any) {
      logger.error(`Failed to get current secret: ${error.message}`);
      return null;
    }
  }

  /**
   * Get secret by version (for token verification)
   */
  static async getSecretByVersion(version: number): Promise<SecretVersion | null> {
    try {
      const secrets = await this.getSecrets();
      return secrets.find((s) => s.version === version) || null;
    } catch (error: any) {
      logger.error(`Failed to get secret version ${version}: ${error.message}`);
      return null;
    }
  }

  /**
   * Create initial secret version
   */
  private static async createInitialSecret(): Promise<void> {
    const secret = process.env.JWT_SECRET || crypto.randomBytes(64).toString("hex");
    
    const secretVersion: SecretVersion = {
      version: 1,
      secret,
      createdAt: new Date(),
      isActive: true,
      algorithm: "HS256",
    };

    const secrets = [secretVersion];
    await sessionCache.set(this.CACHE_KEY, secrets, 3600);

    logger.info("Created initial secret version 1");
  }

  /**
   * Rotate secrets (create new version)
   */
  static async rotateSecret(): Promise<SecretVersion> {
    try {
      const secrets = await this.getSecrets();
      const currentVersion = Math.max(...secrets.map((s) => s.version), 0);
      const newVersion = currentVersion + 1;

      // Generate new secret
      const newSecret = crypto.randomBytes(64).toString("hex");

      const secretVersion: SecretVersion = {
        version: newVersion,
        secret: newSecret,
        createdAt: new Date(),
        isActive: true,
        algorithm: "HS256",
      };

      // Deactivate old active secrets
      secrets.forEach((s) => {
        if (s.isActive) {
          s.isActive = false;
          s.expiresAt = new Date(
            Date.now() + this.config.gracePeriodDays * 24 * 60 * 60 * 1000
          );
        }
      });

      // Add new secret
      secrets.push(secretVersion);

      // Keep only max versions
      const sortedSecrets = secrets.sort((a, b) => b.version - a.version);
      const trimmedSecrets = sortedSecrets.slice(0, this.config.maxVersions);

      // Update cache
      await sessionCache.set(this.CACHE_KEY, trimmedSecrets, 3600);
      await sessionCache.set(this.LAST_ROTATION_KEY, new Date().toISOString(), 86400);

      logger.info(`Secret rotated to version ${newVersion}`, {
        previousVersion: currentVersion,
        totalVersions: trimmedSecrets.length,
        gracePeriodDays: this.config.gracePeriodDays,
      });

      // Log security event
      await this.logSecurityEvent("SECRET_ROTATED", {
        newVersion,
        previousVersion: currentVersion,
        timestamp: new Date().toISOString(),
      });

      return secretVersion;
    } catch (error: any) {
      logger.error(`Failed to rotate secret: ${error.message}`);
      throw error;
    }
  }

  /**
   * Check if rotation is needed and perform it
   */
  static async checkAndRotate(): Promise<boolean> {
    try {
      const lastRotation = (await sessionCache.get(this.LAST_ROTATION_KEY)) as string | null;
      
      if (!lastRotation) {
        // No rotation record, set it now
        await sessionCache.set(this.LAST_ROTATION_KEY, new Date().toISOString(), 86400);
        return false;
      }

      const lastRotationDate = new Date(lastRotation);
      const daysSinceRotation = Math.floor(
        (Date.now() - lastRotationDate.getTime()) / (24 * 60 * 60 * 1000)
      );

      if (daysSinceRotation >= this.config.rotationIntervalDays) {
        logger.info(`Auto-rotating secret (${daysSinceRotation} days since last rotation)`);
        await this.rotateSecret();
        return true;
      }

      return false;
    } catch (error: any) {
      logger.error(`Failed to check rotation: ${error.message}`);
      return false;
    }
  }

  /**
   * Verify if a secret version is still valid (within grace period)
   */
  static async isVersionValid(version: number): Promise<boolean> {
    try {
      const secretVersion = await this.getSecretByVersion(version);
      
      if (!secretVersion) return false;
      if (secretVersion.isActive) return true;
      
      // Check if within grace period
      if (secretVersion.expiresAt) {
        return new Date() < secretVersion.expiresAt;
      }

      return false;
    } catch (error: any) {
      logger.error(`Failed to validate version ${version}: ${error.message}`);
      return false;
    }
  }

  /**
   * Clean up expired secret versions
   */
  static async cleanupExpiredSecrets(): Promise<number> {
    try {
      const secrets = await this.getSecrets();
      const now = new Date();
      
      const validSecrets = secrets.filter((s) => {
        if (s.isActive) return true;
        if (!s.expiresAt) return true;
        return now < s.expiresAt;
      });

      const removedCount = secrets.length - validSecrets.length;
      
      if (removedCount > 0) {
        await sessionCache.set(this.CACHE_KEY, validSecrets, 3600);
        logger.info(`Cleaned up ${removedCount} expired secret versions`);
      }

      return removedCount;
    } catch (error: any) {
      logger.error(`Failed to cleanup secrets: ${error.message}`);
      return 0;
    }
  }

  /**
   * Get rotation status
   */
  static async getRotationStatus(): Promise<{
    currentVersion: number;
    lastRotation: string | null;
    nextRotation: string | null;
    totalVersions: number;
    gracePeriodDays: number;
  }> {
    const secrets = await this.getSecrets();
    const currentSecret = secrets.find((s) => s.isActive);
    const lastRotation = (await sessionCache.get(this.LAST_ROTATION_KEY)) as string | null;

    let nextRotation: string | null = null;
    if (lastRotation) {
      const lastDate = new Date(lastRotation);
      const nextDate = new Date(
        lastDate.getTime() + this.config.rotationIntervalDays * 24 * 60 * 60 * 1000
      );
      nextRotation = nextDate.toISOString();
    }

    return {
      currentVersion: currentSecret?.version || 0,
      lastRotation,
      nextRotation,
      totalVersions: secrets.length,
      gracePeriodDays: this.config.gracePeriodDays,
    };
  }

  /**
   * Log security event
   */
  private static async logSecurityEvent(
    event: string,
    metadata: Record<string, any>
  ): Promise<void> {
    try {
      // Store in Redis for real-time monitoring
      const eventKey = `security:events:${event}:${Date.now()}`;
      const eventData = {
        event,
        ...metadata,
        timestamp: new Date().toISOString(),
      };

      await sessionCache.set(eventKey, eventData, 86400); // 24 hours
      logger.info(`Security event logged: ${event}`, metadata);
    } catch (error: any) {
      logger.error(`Failed to log security event: ${error.message}`);
    }
  }

  /**
   * Prepare for vault integration (placeholder for future implementation)
   */
  static async integrateWithVault(config: {
    provider: "aws" | "azure" | "hashicorp";
    endpoint?: string;
    credentials?: any;
  }): Promise<void> {
    logger.info("Vault integration placeholder - to be implemented", config);
    
    // TODO: Implement vault integration
    // - AWS Secrets Manager: Use AWS SDK
    // - Azure Key Vault: Use Azure SDK
    // - HashiCorp Vault: Use vault client
    
    throw new Error("Vault integration not yet implemented. Set JWT_SECRET in environment.");
  }
}

// Auto-rotation scheduler
export function startSecretRotationScheduler(): void {
  // Check for rotation every 24 hours
  const ROTATION_CHECK_INTERVAL = 24 * 60 * 60 * 1000;

  setInterval(async () => {
    try {
      await SecretRotationService.checkAndRotate();
      await SecretRotationService.cleanupExpiredSecrets();
    } catch (error: any) {
      logger.error(`Secret rotation scheduler error: ${error.message}`);
    }
  }, ROTATION_CHECK_INTERVAL);

  logger.info("Secret rotation scheduler started");
}