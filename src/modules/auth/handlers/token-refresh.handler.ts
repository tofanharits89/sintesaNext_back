import type { Request } from "express";
import { SessionService } from "../services/session.service.js";
import {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
} from "../../../utils/jwt.js";
import logger from "../../../config/logger.js";
import crypto from "crypto";
import { User } from "../../../models/index.js";
import { ValidationError, AuthenticationError } from "../../../utils/standardErrors.js";
import {
  generateDeviceFingerprint,
  validateDeviceFingerprint,
} from "../../../utils/deviceFingerprint.js";

interface TokenRefreshInput {
  refreshToken: string;
}

interface TokenRefreshResult {
  accessToken: string;
  refreshToken: string;
}

export class TokenRefreshHandler {
  /**
   * Extract refresh token from request
   */
  static extractRefreshToken(req: Request): string {
    const bodyToken = (req as any)?.body?.refreshToken;
    const cookieToken =
      (req as any)?.cookies?.refreshToken || (req as any)?.cookies?.refresh_token;
    const refreshToken = bodyToken || cookieToken;

    if (!refreshToken) {
      throw new ValidationError("Refresh token is required", { field: "refreshToken" } as any);
    }

    return refreshToken;
  }

  /**
   * Verify and decode refresh token
   */
  static async verifyToken(refreshToken: string): Promise<any> {
    try {
      return await verifyRefreshToken(refreshToken);
    } catch (error) {
      logger.warn(`Invalid refresh token attempt`);
      throw new AuthenticationError("Invalid or expired refresh token");
    }
  }

  /**
   * Get and validate session
   */
  static async getAndValidateSession(
    refreshToken: string,
    decoded: any,
    req: Request,
  ): Promise<any> {
    const currentDevice = generateDeviceFingerprint(req);

    const session = await SessionService.getSessionByRefreshToken(refreshToken, {
      deviceFingerprint: currentDevice.fingerprint,
    });

    if (!session) {
      logger.warn(`Refresh token not found in database`);
      throw new AuthenticationError("Invalid refresh token");
    }

    if (session.is_active !== true) {
      logger.warn(`Refresh token session is inactive`, {
        sessionId: session.id,
        userId: decoded.userId,
        reason: "Session was invalidated (likely by new device login)",
      });
      throw new AuthenticationError("Session has been invalidated");
    }

    // Validate device fingerprint
    if (session.device_fingerprint) {
      const validation = validateDeviceFingerprint(
        currentDevice,
        session.device_fingerprint,
        session.id,
      );

      if (!validation.valid) {
        logger.warn("Refresh token device fingerprint validation failed", {
          sessionId: session.id,
          reason: validation.reason,
        });

        await SessionService.deactivateSession(session.id);
        throw new AuthenticationError("Device fingerprint mismatch");
      }
    }

    return session;
  }

  /**
   * Get and validate user
   */
  static async getAndValidateUser(userId: number): Promise<any> {
    const user = await (User as any).findByPk(userId);

    if (!user || user.status !== "active") {
      throw new AuthenticationError("User not found or disabled");
    }

    return user;
  }

  /**
   * Generate new tokens
   */
  static async generateNewTokens(
    user: any,
    currentFingerprint: string,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const tokenPayload = {
      id: user.id,
      userId: user.id,
      username: user.username,
      role: user.role,
      fingerprint: currentFingerprint,
    };

    const newAccessTokenResult = await generateAccessToken(tokenPayload as any);
    const newRefreshTokenResult = await generateRefreshToken(tokenPayload as any);

    return {
      accessToken: newAccessTokenResult.token,
      refreshToken: newRefreshTokenResult.token,
    };
  }

  /**
   * Update session with new tokens
   */
  static async updateSession(
    sessionId: string,
    accessToken: string,
    refreshToken: string,
    fingerprint: string,
  ): Promise<void> {
    await SessionService.updateSession(sessionId, {
      token_hash: crypto.createHash("sha256").update(accessToken).digest("hex"),
      refresh_token_hash: crypto.createHash("sha256").update(refreshToken).digest("hex"),
      device_fingerprint: fingerprint,
      last_activity: new Date(),
      expires_at: new Date(Date.now() + 8 * 60 * 60 * 1000),
    });
  }

  /**
   * Main token refresh handler
   */
  static async handle(req: Request): Promise<TokenRefreshResult> {
    const refreshToken = this.extractRefreshToken(req);
    const decoded = await this.verifyToken(refreshToken);

    const session = await this.getAndValidateSession(refreshToken, decoded, req);
    const user = await this.getAndValidateUser(decoded.userId);

    const currentDevice = generateDeviceFingerprint(req);
    const { accessToken, refreshToken: newRefreshToken } = await this.generateNewTokens(
      user,
      currentDevice.fingerprint,
    );

    await this.updateSession(session.id, accessToken, newRefreshToken, currentDevice.fingerprint);

    logger.info(`Token refreshed for user: ${user.username}`);

    return {
      accessToken,
      refreshToken: newRefreshToken,
    };
  }
}
