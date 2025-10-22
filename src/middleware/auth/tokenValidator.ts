import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../../config/index.js';

export interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    username: string;
    role: string;
  };
}

export function validateToken(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN
  
  if (!token) {
    return res.status(401).json({ 
      error: 'Access token required',
      code: 'TOKEN_MISSING'
    });
  }

  try {
    const decoded = jwt.verify(token, config.auth.jwtSecret!) as any;
    
    // Validate required fields
    if (!decoded.id || !decoded.username) {
      return res.status(401).json({ 
        error: 'Invalid token structure',
        code: 'TOKEN_INVALID'
      });
    }

    req.user = {
      id: decoded.id,
      username: decoded.username,
      role: decoded.role || 'user',
    };
    
    next();
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      return res.status(401).json({ 
        error: 'Token expired',
        code: 'TOKEN_EXPIRED'
      });
    }
    
    if (error instanceof jwt.JsonWebTokenError) {
      return res.status(401).json({ 
        error: 'Invalid token',
        code: 'TOKEN_INVALID'
      });
    }
    
    return res.status(500).json({ 
      error: 'Token validation failed',
      code: 'TOKEN_ERROR'
    });
  }
}

export function optionalTokenValidation(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.split(' ')[1];
  
  if (!token) {
    // No token provided, continue without authentication
    return next();
  }

  // Try to validate token but don't block if it fails
  try {
    const decoded = jwt.verify(token, config.auth.jwtSecret!) as any;
    
    if (decoded.id && decoded.username) {
      req.user = {
        id: decoded.id,
        username: decoded.username,
        role: decoded.role || 'user',
      };
    }
  } catch (error) {
    // Ignore token validation errors for optional validation
  }
  
  next();
}