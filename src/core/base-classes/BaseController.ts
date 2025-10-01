import { Request, Response, NextFunction } from "express";
import { validationResult } from "express-validator";
import logger from "../../config/logger.js";

export abstract class BaseController {
  protected logger = logger;

  /**
   * Handle validation errors from express-validator
   */
  protected handleValidationErrors(req: Request, res: Response): boolean {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      this.badRequest(res, "Validation failed", errors.array());
      return true;
    }
    return false;
  }

  /**
   * Standard success response
   */
  protected ok<T>(res: Response, data?: T, message?: string): Response {
    return res.status(200).json({
      success: true,
      data,
      message,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Standard created response
   */
  protected created<T>(res: Response, data?: T, message?: string): Response {
    return res.status(201).json({
      success: true,
      data,
      message: message || "Resource created successfully",
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Standard bad request response
   */
  protected badRequest(res: Response, message: string, details?: any): Response {
    return res.status(400).json({
      success: false,
      error: {
        code: "BAD_REQUEST",
        message,
        details,
      },
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Standard not found response
   */
  protected notFound(res: Response, message: string = "Resource not found"): Response {
    return res.status(404).json({
      success: false,
      error: {
        code: "NOT_FOUND",
        message,
      },
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Standard internal server error response
   */
  protected internalServerError(res: Response, error?: Error): Response {
    this.logger.error("Internal server error:", error);
    
    return res.status(500).json({
      success: false,
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: process.env.NODE_ENV === "production" 
          ? "Internal server error" 
          : error?.message || "Internal server error",
      },
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Extract pagination parameters
   */
  protected getPagination(req: Request): { page: number; limit: number; offset: number } {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20));
    const offset = (page - 1) * limit;
    
    return { page, limit, offset };
  }
}