import { Request, Response, NextFunction } from "express";
import { hasPermission } from "../utils/rbac.js";
import logger from "../config/logger.js";
import { AuthenticationError } from "../utils/standardErrors.js";

/**
 * Authorization middleware - checks if user has required permission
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
 * Check if user has required role or higher (hierarchical)
 * Note: This uses hierarchical checking - higher roles have access to lower role endpoints
 */
export const requireRole = (requiredRole: string) => {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      // Ensure user is authenticated
      if (!req.user) {
        return next(new AuthenticationError("Authentication required"));
      }

      // Define role hierarchy
      const roleHierarchy = {
        super_admin: 5,
        co_admin: 4,
        kantor_pusat: 3,
        kanwil_djpb: 2,
        kppn: 1,
        lainnya: 0,
      };

      const userLevel = roleHierarchy[req.user.role as keyof typeof roleHierarchy] || 0;
      const requiredLevel = roleHierarchy[requiredRole as keyof typeof roleHierarchy] || 0;

      if (userLevel < requiredLevel) {
        logger.warn(
          `Access denied for user ${req.user.username} (${req.user.role}). Required role: ${requiredRole}`,
        );
        return next(new AuthenticationError("Insufficient permissions"));
      }

      next();
    } catch (error: any) {
      logger.error(`Role check middleware error: ${error.message}`);
      return next(new AuthenticationError("Internal server error"));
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

