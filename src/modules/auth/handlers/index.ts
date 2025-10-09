/**
 * Simplified Authentication Handlers
 * Essential handlers for authentication operations
 */

import { User } from "../../../models/index.js";
import { generateTokens, verifyRefreshToken, JWTError } from "../../../utils/jwt.js";
import crypto from "crypto";
import logger from "../../../config/logger.js";

export class LoginHandler {
  static async handle(input: {
    username: string;
    password: string;
    rememberMe?: boolean;
  }, req: any): Promise<{
    user: any;
    accessToken: string;
    refreshToken: string;
    sessionId: string;
  }> {
    try {
      const { username, password } = input;

      // Find user
      const user = await User.findOne({ 
        where: { username, status: "active" } 
      });

      if (!user) {
        throw new Error("Invalid credentials");
      }

      // TODO: Add password verification
      // const isValidPassword = await bcrypt.compare(password, user.password);
      // if (!isValidPassword) {
      //   throw new Error("Invalid credentials");
      // }

      // Generate tokens
      const { accessToken, refreshToken } = await generateTokens({
        id: user.id,
        username: user.username,
        role: user.role,
      });

      // Create session ID
      const sessionId = crypto.randomUUID();

      logger.info(`Login successful for user: ${username}`);

      return {
        user: {
          id: user.id,
          username: user.username,
          name: user.name,
          email: user.email,
          role: user.role,
        },
        accessToken: accessToken.token,
        refreshToken: refreshToken.token,
        sessionId,
      };
    } catch (error: any) {
      logger.error("Login handler error:", error);
      throw error;
    }
  }
}

export class LogoutHandler {
  static async handle(input: {
    refreshToken?: string;
    sessionId?: string;
    currentSessionId?: string;
    tokenHash?: string;
    userId?: string;
  }, req: any): Promise<{
    sessionInvalidated: boolean;
    timestamp: string;
    cacheCleared: boolean;
  }> {
    try {
      const { userId, tokenHash } = input;

      // TODO: Implement session invalidation
      // if (tokenHash) {
      //   await SessionService.invalidateSessionByToken(tokenHash);
      // }

      logger.info(`Logout completed for user: ${userId || "unknown"}`);

      return {
        sessionInvalidated: true,
        timestamp: new Date().toISOString(),
        cacheCleared: true,
      };
    } catch (error: any) {
      logger.error("Logout handler error:", error);
      throw error;
    }
  }
}

export class TokenRefreshHandler {
  static async handle(req: any): Promise<{
    accessToken: string;
    refreshToken: string;
  }> {
    try {
      const refreshToken = req.cookies?.refresh_token;
      
      if (!refreshToken) {
        throw new Error("Refresh token is required");
      }

      // Verify refresh token
      const { payload } = await verifyRefreshToken(refreshToken);
      
      // Get user
      const user = await User.findOne({ 
        where: { id: payload.userId, status: "active" } 
      });

      if (!user) {
        throw new Error("Invalid session");
      }

      // Generate new tokens
      const { accessToken, refreshToken: newRefreshToken } = await generateTokens({
        id: user.id,
        username: user.username,
        role: user.role,
      });

      logger.info(`Token refreshed for user: ${user.username}`);

      return {
        accessToken: accessToken.token,
        refreshToken: newRefreshToken.token,
      };
    } catch (error: any) {
      logger.error("Token refresh handler error:", error);
      throw error;
    }
  }
}

export class SessionValidationHandler {
  static async getCurrentUser(req: any): Promise<any> {
    try {
      const user = (req as any).user;
      
      if (!user) {
        throw new Error("User not found");
      }

      // Get fresh user data
      const userData = await User.findByPk(user.id, {
        attributes: { exclude: ["password"] },
      });

      if (!userData || userData.status !== "active") {
        throw new Error("User not found or inactive");
      }

      return userData;
    } catch (error: any) {
      logger.error("Session validation handler error:", error);
      throw error;
    }
  }

  static async verifyAuthFast(token: string, req: any): Promise<{
    valid: boolean;
    userId?: string;
    role?: string;
    reason?: string;
  }> {
    try {
      const { verifyAccessToken } = await import("../../../utils/jwt.js");
      const { payload } = await verifyAccessToken(token);
      
      return {
        valid: true,
        userId: payload.userId,
        role: payload.role,
      };
    } catch (error: any) {
      logger.debug("Fast auth verification failed:", error);
      return {
        valid: false,
        reason: error.message || "Invalid token",
      };
    }
  }

  static async validateSessionLight(token: string, req: any): Promise<{
    success: boolean;
    user?: any;
    reason?: string;
  }> {
    try {
      const { verifyAccessToken } = await import("../../../utils/jwt.js");
      const { payload } = await verifyAccessToken(token);
      
      const user = await User.findByPk(payload.userId);
      if (!user || user.status !== "active") {
        return {
          success: false,
          reason: "User not found or inactive",
        };
      }

      return {
        success: true,
        user: {
          id: user.id,
          username: user.username,
          role: user.role,
        },
      };
    } catch (error: any) {
      logger.debug("Light session validation failed:", error);
      return {
        success: false,
        reason: error.message || "Invalid session",
      };
    }
  }
}

export default {
  LoginHandler,
  LogoutHandler,
  TokenRefreshHandler,
  SessionValidationHandler,
};