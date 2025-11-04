import { Request, Response, NextFunction } from "express";
import logger from "../config/logger.js";
import { AuthenticationError } from "../utils/standardErrors.js";
import { COOKIE_NAMES, CookieManager } from "../config/cookies.js";
import { getSessionBySid, touchSession, getSessionTTLs } from "../services/sessionStore.js";
import { User } from "../models/index.js";
import { SessionTimeoutManager, getSessionConfig } from "../config/sessionConfig.js";

/**
 * Single-session authentication (sid cookie)
 */
export const authenticate = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");

  try {
    const sid = req.cookies?.[COOKIE_NAMES.SID];
    if (!sid || typeof sid !== 'string') {
      throw new AuthenticationError("Authentication required");
    }

    const session = await getSessionBySid(sid);
    if (!session) {
      throw new AuthenticationError("Session invalidated");
    }

    if (Date.now() >= session.absoluteExpiresAt) {
      throw new AuthenticationError("Session expired");
    }

    // Enforce inactivity timeout before sliding
    {
      const cfg = getSessionConfig(session.role, session.rememberMe);
      const lastActivityAt = new Date(session.lastActivity);
      if (SessionTimeoutManager.isSessionInactive(lastActivityAt, cfg)) {
        throw new AuthenticationError("Session inactive timeout exceeded");
      }
    }

    // hydrate user for request (fresh status/role)
    const user = await User.findByPk(session.userId);
    if (!user || user.status !== 'active') {
      throw new AuthenticationError("User not found or inactive");
    }

    // Use consistent user object structure
    req.user = {
      id: user.id,
      username: user.username,
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
      kdkanwil: user.kd_kanwil,
      kdkppn: user.kd_kppn,
      nmkanwil: user.nm_kanwil,
      nmkppn: user.nm_kppn,
      limitKodeBA: user.limit_kode_ba,
    };

    // sliding window (only after passing inactivity check)
    await touchSession(sid, user.role);

    // Best practice: slide the cookie Max-Age alongside Redis TTL so the browser keeps the session while active
    try {
      const { sessionTimeoutMs } = getSessionTTLs(user.role, Boolean(session.rememberMe));
      CookieManager.setSessionCookie(res, sid, Math.floor(sessionTimeoutMs / 1000));
    } catch (e) {
      logger.warn("[AUTH] Failed to slide session cookie", { error: (e as any)?.message });
    }
    next();
  } catch (err: any) {
    logger.error("[AUTH] Authentication failed:", err?.message || err);
    return next(new AuthenticationError(err?.message || "Authentication failed"));
  }
};

export const optionalAuthenticate = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
  try {
    const sid = req.cookies?.[COOKIE_NAMES.SID];
    if (!sid) { req.user = null as any; return next(); }
    const session = await getSessionBySid(sid);
    if (!session || Date.now() >= session.absoluteExpiresAt) {
      req.user = null as any; return next();
    }

    // Enforce inactivity timeout before sliding (optional auth just drops user on inactivity)
    {
      const cfg = getSessionConfig(session.role, session.rememberMe);
      const lastActivityAt = new Date(session.lastActivity);
      if (SessionTimeoutManager.isSessionInactive(lastActivityAt, cfg)) {
        req.user = null as any; return next();
      }
    }

    const user = await User.findByPk(session.userId);
    if (!user || user.status !== 'active') { req.user = null as any; return next(); }

    // Use consistent user object structure
    req.user = {
      id: user.id,
      username: user.username,
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
      kdkanwil: user.kd_kanwil,
      kdkppn: user.kd_kppn,
      nmkanwil: user.nm_kanwil,
      nmkppn: user.nm_kppn,
      limitKodeBA: user.limit_kode_ba,
    };
    await touchSession(sid, user.role);
    try {
      const { sessionTimeoutMs } = getSessionTTLs(user.role, Boolean(session.rememberMe));
      CookieManager.setSessionCookie(_res, sid, Math.floor(sessionTimeoutMs / 1000));
    } catch {}
    next();
  } catch {
    req.user = null as any; next();
  }
};

// No special processing on logout path in new model
// Removed: logoutAuthenticate stub (logout is CSRF-protected and does not need special auth bypass)

/**
 * Role-based access control middleware - unchanged for compatibility
 */
export const requireRole = (requiredRole: string) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const user = req.user;

    if (!user) {
      return next(new AuthenticationError("Authentication required"));
    }

    const roleHierarchy = {
      super_admin: 5,
      co_admin: 4,
      kantor_pusat: 3,
      kanwil_djpb: 2,
      kppn: 1,
      lainnya: 0,
    };

    const userLevel = roleHierarchy[user.role as keyof typeof roleHierarchy] || 0;
    const requiredLevel = roleHierarchy[requiredRole as keyof typeof roleHierarchy] || 0;

    if (userLevel < requiredLevel) {
      return next(new AuthenticationError("Insufficient permissions"));
    }

    next();
  };
};

/**
 * Require admin role middleware
 */
export const requireAdmin = requireRole("co_admin");

/**
 * Require super admin role middleware
 */
export const requireSuperAdmin = requireRole("super_admin");

export default {
  authenticate,
  optionalAuthenticate,
  requireRole,
  requireAdmin,
  requireSuperAdmin,
};
