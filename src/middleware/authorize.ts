import { Request, Response, NextFunction } from "express";
import { hasPermission } from "../config/roles.js";
import logger from "../config/logger.js";
import { AuthenticationError } from "../utils/standardErrors.js";

/**
 * Authorization middleware - checks if user has required permission
 *
 * DEPRECATED: This middleware is deprecated. Use auth.requireRole from
 * src/middleware/auth.ts instead, which provides the same functionality
 * with better integration.
 *
 * @deprecated Use auth.requireRole instead
 */
export const authorize = (moduleName: string, action: string) => {
  return (req: Request, res: Response, next: NextFunction) => {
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
 * Check if user can access their own resource or has admin privileges
 */
export const authorizeOwnerOrAdmin = (userIdParam: string = "id") => {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      // Ensure user is authenticated
      if (!req.user) {
        return next(new AuthenticationError("Authentication required"));
      }

      const resourceUserId = req.params[userIdParam];
      const isOwner = req.user.id === resourceUserId;
      const isAdmin = ["super_admin", "co_admin"].includes(req.user.role);

      if (!isOwner && !isAdmin) {
        logger.warn(
          `Access denied for user ${req.user.username} to resource owned by user ${resourceUserId}`,
        );
        return next(new AuthenticationError("You can only access your own resources"));
      }

      next();
    } catch (error: any) {
      logger.error(`Owner/Admin authorization middleware error: ${error.message}`);
      return next(new AuthenticationError("Internal server error"));
    }
  };
};

