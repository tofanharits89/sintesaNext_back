import { BaseService } from "../../../core/base-classes/BaseService.js";
import { verifyAccessToken } from "../../../utils/jwt.js";
import { User } from "../../../models/index.js";
import { SessionService } from "../../../services/sessionService.js";
import { AuthenticatedSocket, UserInfo, AuthResult } from "../types/index.js";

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

      const session: any = await SessionService.getSessionByToken(token);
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