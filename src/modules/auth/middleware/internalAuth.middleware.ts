/**
 * Internal Authentication Middleware
 * 
 * Provides signature-based authentication for internal service calls
 * This allows backend services to call protected endpoints without JWT tokens
 */

import { Request, Response, NextFunction } from "express";
import { verifyCacheInvalidationSignature } from "../../../utils/cacheSignature.js";
import logger from "../../../config/logger.js";
import { AuthenticationError } from "../../../utils/standardErrors.js";

/**
 * Middleware to authenticate internal service calls using HMAC signatures
 * Falls back to regular JWT authentication for non-internal calls
 */
export const internalOrJwtAuth = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  // Check if this is an internal service call
  const isInternalRequest = req.headers['x-internal-request'] === 'true';
  const internalSignature = req.headers['x-internal-signature'] as string;
  
  if (isInternalRequest && internalSignature) {
    // Handle internal service call with signature verification
    try {
      // Get the raw request body for signature verification
      let requestBody = '';
      
      // Try to get the raw body from the request (if available)
      if ((req as any).rawBody) {
        requestBody = (req as any).rawBody;
      } else if (req.body) {
        // Reconstruct the body string from parsed JSON
        requestBody = JSON.stringify(req.body);
      }
      
      // Verify the signature
      const isValidSignature = verifyCacheInvalidationSignature(requestBody, internalSignature);
      
      if (!isValidSignature) {
        logger.warn("[Internal Auth] Invalid signature for internal request", {
          path: req.path,
          method: req.method,
          userAgent: req.headers['user-agent']
        });
        return next(new AuthenticationError("Invalid internal request signature"));
      }
      
      logger.debug("[Internal Auth] Successfully authenticated internal request", {
        path: req.path,
        method: req.method
      });
      
      // Mark request as internally authenticated
      (req as any).isInternalAuth = true;
      (req as any).user = { isInternalService: true };
      
      return next();
      
    } catch (error: any) {
      logger.error("[Internal Auth] Error verifying internal request signature", {
        error: error.message,
        path: req.path
      });
      return next(new AuthenticationError("Internal authentication failed"));
    }
  }
  
  // For non-internal requests, use regular JWT authentication
  const { authenticate } = await import('./auth.middleware.js');
  return authenticate(req, res, next);
};

/**
 * Middleware that ONLY allows internal service calls (no JWT fallback)
 * Use this for endpoints that should only be accessible internally
 */
export const internalOnlyAuth = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const isInternalRequest = req.headers['x-internal-request'] === 'true';
  const internalSignature = req.headers['x-internal-signature'] as string;
  
  if (!isInternalRequest || !internalSignature) {
    logger.warn("[Internal Only Auth] Non-internal request rejected", {
      path: req.path,
      method: req.method,
      userAgent: req.headers['user-agent']
    });
    return next(new AuthenticationError("This endpoint is only accessible to internal services"));
  }
  
  try {
    // Get the raw request body for signature verification
    let requestBody = '';
    
    if ((req as any).rawBody) {
      requestBody = (req as any).rawBody;
    } else if (req.body) {
      requestBody = JSON.stringify(req.body);
    }
    
    // Verify the signature
    const isValidSignature = verifyCacheInvalidationSignature(requestBody, internalSignature);
    
    if (!isValidSignature) {
      logger.warn("[Internal Only Auth] Invalid signature", {
        path: req.path,
        method: req.method
      });
      return next(new AuthenticationError("Invalid internal request signature"));
    }
    
    logger.debug("[Internal Only Auth] Successfully authenticated", {
      path: req.path,
      method: req.method
    });
    
    // Mark request as internally authenticated
    (req as any).isInternalAuth = true;
    (req as any).user = { isInternalService: true };
    
    return next();
    
  } catch (error: any) {
    logger.error("[Internal Only Auth] Error verifying signature", {
      error: error.message,
      path: req.path
    });
    return next(new AuthenticationError("Internal authentication failed"));
  }
};