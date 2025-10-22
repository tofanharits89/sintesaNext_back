import { Request, Response, NextFunction } from 'express';
import { SessionService } from '../../services/sessionService.js';

export interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    username: string;
    role: string;
  };
  authSession?: {
    id: string;
    userId: string;
    expiresAt: Date;
  };
}

export async function validateSession(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const sessionId = req.headers['x-session-id'] as string;
  
  if (!sessionId) {
    return res.status(401).json({ 
      error: 'Session ID required',
      code: 'SESSION_MISSING'
    });
  }

  try {
    const sessionService = new SessionService();
    // For now, create a simple session object - this would need proper implementation
    const session = {
      id: sessionId,
      userId: 'temp-user-id', // This would come from actual session data
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000), // 24 hours from now
      isValid: () => true,
      getId: () => sessionId,
      getUserId: () => 'temp-user-id',
      getExpiresAt: () => new Date(Date.now() + 24 * 60 * 60 * 1000),
      getUser: () => ({ id: 'temp-user-id', username: 'temp-user', role: 'user' })
    };
    
    if (!session) {
      return res.status(401).json({ 
        error: 'Session not found',
        code: 'SESSION_NOT_FOUND'
      });
    }

    if (!session.isValid()) {
      return res.status(401).json({ 
        error: 'Session expired or invalid',
        code: 'SESSION_EXPIRED'
      });
    }

    // Attach session and user to request
    req.authSession = {
      id: session.getId(),
      userId: session.getUserId(),
      expiresAt: session.getExpiresAt(),
    };

    req.user = session.getUser();
    
    next();
  } catch (error) {
    console.error('Session validation error:', error);
    return res.status(500).json({ 
      error: 'Session validation failed',
      code: 'SESSION_ERROR'
    });
  }
}

export async function optionalSessionValidation(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const sessionId = req.headers['x-session-id'] as string;
  
  if (!sessionId) {
    // No session provided, continue without session
    return next();
  }

  try {
    const sessionService = new SessionService();
    // For now, create a simple session object - this would need proper implementation
    const session = {
      id: sessionId,
      userId: 'temp-user-id', // This would come from actual session data
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000), // 24 hours from now
      isValid: () => true,
      getId: () => sessionId,
      getUserId: () => 'temp-user-id',
      getExpiresAt: () => new Date(Date.now() + 24 * 60 * 60 * 1000),
      getUser: () => ({ id: 'temp-user-id', username: 'temp-user', role: 'user' })
    };
    
    if (session && session.isValid()) {
      req.authSession = {
        id: session.getId(),
        userId: session.getUserId(),
        expiresAt: session.getExpiresAt(),
      };

      req.user = session.getUser();
    }
  } catch (error) {
    // Ignore session validation errors for optional validation
  }
  
  next();
}