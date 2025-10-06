import { BaseService } from "../../../core/base-classes/BaseService.js";
import { verifyAccessToken } from "../../../utils/jwt.js";
import { User } from "../../../models/index.js";
import { SessionService } from "../../../services/sessionService.js";
import { AuthenticatedSocket, UserInfo, AuthResult } from "../types/index.js";
import crypto from "crypto";

export class SocketAuthService extends BaseService {
  constructor() {
    super(0); // No caching for auth
  }

  async authenticateSocket(socket: AuthenticatedSocket): Promise<AuthResult> {
    try {
      this.logger.debug(`Authentication attempt for socket ${socket.id}`);

      const token = this.extractAuthToken(socket);
      if (!token) {
        return { success: false, error: "NO_TOKEN", message: "Authentication token not provided" };
      }

      const { payload } = await verifyAccessToken(token);
      if (!payload || !payload.userId) {
        return { success: false, error: "INVALID_TOKEN", message: "Invalid authentication token" };
      }

      // Generate device fingerprint for cache consistency
      const deviceFingerprint = this.generateSocketDeviceFingerprint(socket);
      const session: any = await SessionService.getSessionByToken(token, { deviceFingerprint });
      if (!session) {
        return { success: false, error: "SESSION_EXPIRED", message: "Session expired or invalid" };
      }

      const user = session.user || (await User.findByPk(payload.userId));
      if (!user) {
        return { success: false, error: "USER_NOT_FOUND", message: "User not found" };
      }

      if (user.status !== "active") {
        return { success: false, error: "USER_INACTIVE", message: "User account is not active" };
      }

      const userInfo: UserInfo = {
        id: user.id,
        username: user.username,
        name: user.name,
        role: user.role,
        kanwil: user.kanwil,
        kppn: user.kppn,
        status: user.status,
      };

      return { success: true, user: userInfo, token };
    } catch (error) {
      this.logger.error(`Authentication error for socket ${socket.id}: ${(error as Error).message}`);
      return { success: false, error: "AUTH_ERROR", message: "Authentication failed" };
    }
  }

  private generateSocketDeviceFingerprint(socket: AuthenticatedSocket): string {
    const headers = socket.handshake.headers;
    const xffHeader = headers["x-forwarded-for"];
    const xRealIp = headers["x-real-ip"] || "";
    const ip = Array.isArray(xffHeader)
      ? xffHeader[0]
      : typeof xffHeader === "string"
        ? xffHeader.split(",")[0].trim()
        : xRealIp || socket.handshake.address || "unknown";

    const userAgent = headers["user-agent"] || "";
    const acceptLanguage = headers["accept-language"] || "";
    const clientHints = headers["sec-ch-ua"] || "";
    const deviceId = (headers["x-device-id"] || "").trim();
    const timezone = (headers["x-device-timezone"] || "").trim();
    const locale = (headers["x-device-locale"] || "").trim() || (acceptLanguage.split(",")[0] || "").trim();
    const platform = (headers["x-device-platform"] || headers["sec-ch-ua-platform"] || "").toString().trim();

    // Control whether IP participates in fingerprint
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

    return crypto
      .createHash("sha256")
      .update(fingerprintSource || `${ip}|${userAgent}`)
      .digest("hex")
      .slice(0, 32);
  }

  private extractAuthToken(socket: AuthenticatedSocket): string | null {
    // Try auth object first
    if (socket.handshake.auth?.token) {
      return socket.handshake.auth.token;
    }

    // Try Authorization header
    const authz = socket.handshake.headers?.authorization || socket.handshake.headers?.Authorization;
    if (typeof authz === "string" && authz.toLowerCase().startsWith("bearer ")) {
      const bearer = authz.slice(7).trim();
      if (bearer) return bearer;
    }

    // Try cookies
    const cookies = socket.handshake.headers.cookie;
    if (cookies) {
      const tokenCookieNames = ["accessToken", "access_token", "token", "authToken", "auth_token"];
      
      for (const cookieName of tokenCookieNames) {
        const match = cookies.match(new RegExp(`${cookieName}=([^;]+)`));
        if (match) {
          return decodeURIComponent(match[1]);
        }
      }
    }

    return null;
  }

  async updateSessionActivity(token: string): Promise<void> {
    try {
      await SessionService.updateSessionActivity(token);
    } catch (error) {
      this.logger.debug(`Failed to update session activity: ${(error as Error).message}`);
    }
  }

  async trackSocketConnection(token: string, socketId: string): Promise<void> {
    try {
      await SessionService.trackSocketConnection(token, socketId);
    } catch (error) {
      this.logger.debug(`Failed to track socket connection: ${(error as Error).message}`);
    }
  }

  async trackSocketDisconnection(token: string): Promise<void> {
    try {
      await SessionService.trackSocketDisconnection(token);
    } catch (error) {
      this.logger.debug(`Failed to track socket disconnection: ${(error as Error).message}`);
    }
  }
}