import { hasPermission } from "../utils/rbac.js";
import logger from "../config/logger.js";

// Minimal types to avoid pulling full Express types
 type Req = any;
 type Res = any;
 type Next = any;

/**
 * Authorization middleware - checks if user has required permission
 */
export const authorize = (moduleName: string, action: string) => {
  return (req: Req, res: Res, next: Next) => {
    try {
      // Ensure user is authenticated
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: "Authentication required",
        });
      }

      // Check permission
      if (!hasPermission(req.user.role, moduleName, action)) {
        logger.warn(
          `Access denied for user ${req.user.username} (${req.user.role}) to ${moduleName}:${action}`,
        );
        return res.status(403).json({
          success: false,
          message: "You do not have permission to perform this action",
        });
      }

      next();
    } catch (error: any) {
      logger.error(`Authorization middleware error: ${error.message}`);
      return res.status(500).json({
        success: false,
        message: "Internal server error",
      });
    }
  };
};

/**
 * Check if user has one of the specified roles
 */
export const requireRole = (...roles: string[]) => {
  return (req: Req, res: Res, next: Next) => {
    try {
      // Ensure user is authenticated
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: "Authentication required",
        });
      }

      // Check if user has one of the required roles
      if (!roles.includes(req.user.role)) {
        logger.warn(
          `Access denied for user ${req.user.username} (${req.user.role}). Required roles: ${roles.join(", ")}`,
        );
        return res.status(403).json({
          success: false,
          message: "You do not have the required role to access this resource",
        });
      }

      next();
    } catch (error: any) {
      logger.error(`Role check middleware error: ${error.message}`);
      return res.status(500).json({
        success: false,
        message: "Internal server error",
      });
    }
  };
};

/**
 * Check if user can access their own resource or has admin privileges
 */
export const authorizeOwnerOrAdmin = (userIdParam: string = "id") => {
  return (req: Req, res: Res, next: Next) => {
    try {
      // Ensure user is authenticated
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: "Authentication required",
        });
      }

      const resourceUserId = req.params[userIdParam];
      const isOwner = req.user.id === resourceUserId;
      const isAdmin = ["super_admin", "co_admin"].includes(req.user.role);

      if (!isOwner && !isAdmin) {
        logger.warn(
          `Access denied for user ${req.user.username} to resource owned by user ${resourceUserId}`,
        );
        return res.status(403).json({
          success: false,
          message: "You can only access your own resources",
        });
      }

      next();
    } catch (error: any) {
      logger.error(`Owner/Admin authorization middleware error: ${error.message}`);
      return res.status(500).json({
        success: false,
        message: "Internal server error",
      });
    }
  };
};

