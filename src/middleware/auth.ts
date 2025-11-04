import { Request, Response, NextFunction } from "express";
import logger from "../config/logger.js";
import { AuthenticationError } from "../utils/standardErrors.js";
import { COOKIE_NAMES, CookieManager } from "../config/cookies.js";
import { getSessionBySid, touchSession, getSessionTTLs } from "../services/sessionStore.js";
import { User } from "../models/index.js";
import { SessionTimeoutManager, getSessionConfig } from "../config/sessionConfig.js";
import { hasPermission, getRoleDisplayName, type Role, type ModuleName, type PermissionMap, ROLE_HIERARCHY } from "../config/roles.js";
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
      throw new AuthenticationError("User not found or inactive");
    }

    // Use standardized user context
    req.user = createUserContext(user);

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

    // Use standardized user context
    req.user = createUserContext(user);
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
  return next(new AuthenticationError("Insufficient permissions - admin role required"));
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
    return next(new AuthenticationError("Insufficient permissions - super admin required"));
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

/**
 * Internal helper for role hierarchy checks (for backward compatibility)
 */
const requireRoleHierarchy = (requiredRole: Role | string) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const user = req.user;

    if (!user) {
      return next(new AuthenticationError("Authentication required"));
    }

    const userLevel = ROLE_HIERARCHY[user.role as Role] || 0;
    const requiredLevel = ROLE_HIERARCHY[requiredRole as Role] || 0;

    if (userLevel < requiredLevel) {
      logger.warn(
        `Access denied for user ${user.username} (${user.role}). Required role: ${requiredRole}`,
      );
      return next(new AuthenticationError("Insufficient permissions"));
    }

    next();
  };
};

export default {
  authenticate,
  optionalAuthenticate,
  requireRole,
  requireAdmin,
  requireSuperAdmin,
  requireAdminRBAC,
};
