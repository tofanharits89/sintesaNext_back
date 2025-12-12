import { Request, Response, NextFunction } from "express";
import logger from "../config/logger.js";
import { AuthenticationError, StandardError } from "../utils/standardErrors.js";
import { COOKIE_NAMES, CookieManager } from "../config/cookies.js";
import { getSessionBySid, touchSession, getSessionTTLs } from "../services/infrastructure/session/sessionStore.js";
import { User } from "../models/index.js";
import { SessionTimeoutManager, getSessionConfig, getSessionCookieMaxAge } from "../config/sessionConfig.js";
import { hasPermission, getRoleDisplayName, type Role, type ModuleName, type PermissionMap } from "../shared/rbac.js";
import { createUserContext } from "../utils/userContext.js";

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
      throw new AuthenticationError("User account is not active");
    }

    // Use standardized user context
    req.user = createUserContext(user);

    // Dynamic session touch throttling based on time until expiry
    const lastActivity = new Date(session.lastActivity).getTime();
    const now = Date.now();
    const cfg = getSessionConfig(user.role, Boolean(session.rememberMe));
    
    // Calculate time until inactivity timeout
    const timeUntilExpiry = cfg.sessionTimeout - (now - lastActivity);
    const expiryPercent = (timeUntilExpiry / cfg.sessionTimeout) * 100;
    
    // Dynamic throttle: touch more frequently as expiry approaches
    let throttle: number;
    if (expiryPercent < 25) {
      throttle = 30 * 1000; // 30 seconds when < 25% remaining
    } else if (expiryPercent < 50) {
      throttle = 60 * 1000; // 1 minute when < 50% remaining
    } else {
      throttle = 120 * 1000; // 2 minutes when > 50% remaining
    }

    if (now - lastActivity > throttle) {
      try {
        await touchSession(sid, user.role);
        logger.debug(`[AUTH] Session touched: ${sid}`);
      } catch (error: any) {
        logger.error("[AUTH] Touch failed:", { sid, error: error?.message });
      }
    }

    // Set cookie Max-Age to match absolute timeout
    try {
      const cookieMaxAgeSeconds = getSessionCookieMaxAge(cfg);
      CookieManager.setSessionCookie(res, sid, cookieMaxAgeSeconds);

      logger.debug(`[AUTH] Session cookie refreshed`, {
        sid,
        cookieMaxAgeHours: cookieMaxAgeSeconds / 3600,
      });
    } catch (e) {
      logger.warn("[AUTH] Failed to set session cookie", { error: (e as any)?.message });
    }

    // Mark that authentication passed - used by CSRF protection
    (req as any)._authPassed = true;

    next();
  } catch (err: any) {
    logger.error("[AUTH] Authentication failed:", err?.message || err);

    // If it's our own AuthenticationError, pass through as-is
    if (err instanceof AuthenticationError) {
      return next(err);
    }

    // For infrastructure/DB/Redis issues, surface a 503 so clients don't log the user out
    const infraError = new StandardError(
      "Authentication service temporarily unavailable",
      "AUTH_BACKEND_UNAVAILABLE",
      "internal",
      503,
      { cause: err?.message || err }
    );
    return next(infraError);
  }
};

// No special processing on logout path in new model
// Removed: logoutAuthenticate stub (logout is CSRF-protected and does not need special auth bypass)

/**
 * Role-based access control middleware using RBAC
 * Checks if user has permission for a specific module and action
 */
export const requireRole = (moduleName: ModuleName, action: string) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const user = req.user;

    if (!user) {
      return next(new AuthenticationError("Authentication required"));
    }

    if (!hasPermission(user.role, moduleName, action)) {
      logger.warn(
        `Access denied for user ${user.username} (${user.role}) to ${moduleName}:${action}`,
      );
      return next(new AuthenticationError("Insufficient permissions"));
    }

    next();
  };
};

/**
 * Require admin role middleware
 * Checks for co_admin or super_admin role (backward compatible)
 */
export const requireAdmin = (req: Request, res: Response, next: NextFunction): void => {
  const user = req.user;

  if (!user) {
    return next(new AuthenticationError("Authentication required"));
  }

  // Allow super_admin and co_admin
  if (user.role === "super_admin" || user.role === "co_admin") {
    return next();
  }

  logger.warn(
    `Access denied for user ${user.username} (${user.role}). Required role: co_admin or super_admin`,
  );
    return next(new AuthenticationError("Insufficient permissions"));
};

/**
 * Require super admin role middleware
 * Checks specifically for super_admin role
 */
export const requireSuperAdmin = (req: Request, res: Response, next: NextFunction): void => {
  const user = req.user;

  if (!user) {
    return next(new AuthenticationError("Authentication required"));
  }

  // Check for super_admin role specifically
  if (user.role !== "super_admin") {
    logger.warn(
      `Access denied for user ${user.username} (${user.role}). Required role: super_admin`,
    );
    return next(new AuthenticationError("Insufficient permissions"));
  }

  next();
};

/**
 * Alternative admin check using RBAC (for new code)
 * Usage: requireAdminRBAC("users", "edit")
 */
export const requireAdminRBAC = (moduleName: ModuleName, action: string) => {
  return requireRole(moduleName, action);
};



export default {
  authenticate,
  requireRole,
  requireAdmin,
  requireSuperAdmin,
  requireAdminRBAC,
};
