/**
 * Unified Token Validation Service
 * 
 * Standardizes token validation across all endpoints with three validation levels:
 * 1. FAST - Cache-only validation (no DB lookup)
 * 2. LIGHT - JWT verification + optional DB lookup with retries
 * 3. FULL - Complete validation with DB session verification
 */

import type { Request } from 'express';
import crypto from 'crypto';
import { verifyAccessToken, JWTError } from '../utils/jwt.js';
import { SessionService } from './sessionService.js';
import { sessionCache } from './redisCache.js';
import { Session } from '../models/index.js';
import { SessionLockManager } from './sessionLock.js';
import logger from '../config/logger.js';

export enum ValidationLevel {
  FAST = 'fast',     // Cache-only, no DB lookup
  LIGHT = 'light',   // JWT + optional DB with retries
  FULL = 'full'      // Complete validation with DB
}

export interface ValidationResult {
  valid: boolean;
  userId?: number;
  sessionId?: string;
  user?: any;
  role?: string;
  reason?: string;
  metadata?: {
    validationLevel: ValidationLevel;
    cacheHit: boolean;
    dbChecked: boolean;
    retried?: boolean;
    lockDetected?: boolean;
    duration: number;
  };
}

export interface ValidationOptions {
  level?: ValidationLevel;
  allowExpired?: boolean;
  clockTolerance?: number;
  skipCache?: boolean;
  maxRetries?: number;
  retryDelay?: number;
}

export class TokenValidationService {
  private static instance: TokenValidationService;
  
  private constructor() {}
  
  static getInstance(): TokenValidationService {
    if (!TokenValidationService.instance) {
      TokenValidationService.instance = new TokenValidationService();
    }
    return TokenValidationService.instance;
  }
  
  /**
   * Main validation method with configurable level
   */
  async validateToken(
    token: string,
    req?: Request,
    options: ValidationOptions = {}
  ): Promise<ValidationResult> {
    const startTime = Date.now();
    const {
      level = ValidationLevel.LIGHT,
      allowExpired = false,
      clockTolerance = 30, // 30 seconds tolerance
      skipCache = false,
      maxRetries = 2,
      retryDelay = 100
    } = options;
    
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    
    logger.info(`[TokenValidation] Starting validation`, {
      level,
      tokenHash: tokenHash.substring(0, 12) + '...',
      hasRequest: !!req,
      skipCache
    });
    
    try {
      // Step 1: Verify JWT signature and basic claims
      logger.info(`[TokenValidation] Step 1: Verifying JWT...`);
      const jwtResult = await this.verifyJWT(token, { allowExpired, clockTolerance });
      logger.info(`[TokenValidation] JWT verification result:`, { valid: jwtResult.valid, reason: jwtResult.reason });
      
      if (!jwtResult.valid) {
        return {
          valid: false,
          reason: jwtResult.reason,
          metadata: {
            validationLevel: level,
            cacheHit: false,
            dbChecked: false,
            duration: Date.now() - startTime
          }
        };
      }
      
      // Step 2: Check for logout flags (bypass cache)
      logger.info(`[TokenValidation] Step 2: Checking logout status...`);
      const isLoggedOut = await this.checkLogoutStatus(tokenHash, jwtResult.payload?.userId);
      logger.info(`[TokenValidation] Logout status check result:`, { isLoggedOut });
      if (isLoggedOut) {
        return {
          valid: false,
          reason: 'TOKEN_LOGGED_OUT',
          metadata: {
            validationLevel: level,
            cacheHit: false,
            dbChecked: false,
            duration: Date.now() - startTime
          }
        };
      }
      
      // Step 3: Perform level-specific validation
      logger.info(`[TokenValidation] Step 3: Performing ${level} validation...`);
      let result: ValidationResult;
      switch (level) {
        case ValidationLevel.FAST:
          result = await this.validateFastInternal(token, jwtResult.payload, req, { skipCache });
          break;
        case ValidationLevel.LIGHT:
          logger.info(`[TokenValidation] Calling validateLightInternal...`);
          result = await this.validateLightInternal(token, jwtResult.payload, req, {
            skipCache,
            maxRetries,
            retryDelay
          });
          break;
        case ValidationLevel.FULL:
          result = await this.validateFullInternal(token, jwtResult.payload, req);
          break;
        default:
          throw new Error(`Unknown validation level: ${level}`);
      }
      
      // Step 4: Get user data if validation succeeded
      if (result.valid && !result.user) {
        result.user = await this.getUserData(jwtResult.payload?.userId);
        if (!result.user) {
          return {
            valid: false,
            reason: 'USER_NOT_FOUND',
            metadata: {
              validationLevel: level,
              cacheHit: false,
              dbChecked: true,
              duration: Date.now() - startTime
            }
          };
        }
      }
      
      return {
        ...result,
        userId: jwtResult.payload?.userId,
        role: jwtResult.payload?.role,
        metadata: {
          validationLevel: level,
          cacheHit: result.metadata?.cacheHit ?? false,
          dbChecked: result.metadata?.dbChecked ?? false,
          retried: result.metadata?.retried,
          lockDetected: result.metadata?.lockDetected,
          duration: Date.now() - startTime
        }
      };
      
    } catch (error: any) {
      logger.error(`[TokenValidation] Unexpected error`, {
        error: error.message,
        stack: error.stack,
        level,
        tokenHash: tokenHash.substring(0, 12) + '...'
      });
      
      return {
        valid: false,
        reason: 'VALIDATION_ERROR',
        metadata: {
          validationLevel: level,
          cacheHit: false,
          dbChecked: false,
          duration: Date.now() - startTime
        }
      };
    }
  }
  
  /**
   * Fast validation - cache only, no DB lookup (PRIVATE - internal use only)
   */
  private async validateFastInternal(
    token: string,
    payload: any,
    req?: Request,
    options: { skipCache?: boolean } = {}
  ): Promise<ValidationResult> {
    const startTime = Date.now();
    const { skipCache = false } = options;
    
    if (skipCache) {
      return {
        valid: true,
        sessionId: payload.sessionId,
        metadata: {
          validationLevel: ValidationLevel.FAST,
          cacheHit: false,
          dbChecked: false,
          duration: Date.now() - startTime
        }
      };
    }
    
    // Use SessionService cache validation
    const authResult = await SessionService.verifyAuthToken(token);
    
    return {
      valid: authResult.valid,
      sessionId: payload.sessionId,
      metadata: {
        validationLevel: ValidationLevel.FAST,
        cacheHit: authResult.valid, // Assuming cache hit if valid
        dbChecked: false,
        duration: Date.now() - startTime
      }
    };
  }
  
  /**
   * Light validation - JWT + optional DB with retries (PRIVATE - internal use only)
   */
  private async validateLightInternal(
    token: string,
    payload: any,
    req?: Request,
    options: {
      skipCache?: boolean;
      maxRetries?: number;
      retryDelay?: number;
    } = {}
  ): Promise<ValidationResult> {
    const { skipCache = false, maxRetries = 2, retryDelay = 100 } = options;
    
    // Check for user lock to prevent race conditions
    let lockDetected = false;
    if (payload?.userId) {
      const lockKey = `session_lock:user:${payload.userId}`;
      try {
        const client = sessionCache.getClient();
        const lockExists = client ? await client.get(lockKey) : await sessionCache.get(lockKey);
        if (lockExists) {
          lockDetected = true;
          logger.debug(`[TokenValidation] User lock detected, waiting`, {
            userId: payload.userId,
            tokenAge: payload?.iat ? Date.now() - payload.iat * 1000 : null
          });
          
          // Wait briefly for login operation to complete
          await new Promise(resolve => setTimeout(resolve, 200));
        }
      } catch (lockCheckError: any) {
        logger.debug(`[TokenValidation] Could not check user lock`, {
          userId: payload.userId,
          error: lockCheckError.message
        });
      }
    }
    
    // Try cache first unless skipped
    if (!skipCache) {
      try {
        logger.info(`[TokenValidation] Calling SessionService.getSessionByToken...`);
        
        // Add timeout to prevent hanging
        const sessionPromise = SessionService.getSessionByToken(token);
        const timeoutPromise = new Promise((_, reject) => 
          setTimeout(() => reject(new Error('Session lookup timeout after 5s')), 5000)
        );
        
        const session = await Promise.race([sessionPromise, timeoutPromise]) as any;
        
        logger.info(`[TokenValidation] SessionService returned:`, {
          hasSession: !!session,
          isActive: session?.is_active
        });
        
        if (session?.is_active) {
          return {
            valid: true,
            sessionId: session.id,
            metadata: {
              validationLevel: ValidationLevel.LIGHT,
              cacheHit: true,
              dbChecked: false,
              lockDetected: lockDetected,
              duration: 0 // Will be set by caller
            }
          };
        }
      } catch (error: any) {
        logger.warn(`[TokenValidation] Session lookup failed: ${error.message}`);
        // Continue to retry logic below
      }
    }
    
    // For fresh tokens, retry with delay
    const now = Date.now();
    const tokenAge = payload.iat ? now - payload.iat * 1000 : Infinity;
    const isFreshToken = tokenAge < 2000; // Less than 2 seconds
    
    if (isFreshToken && maxRetries > 0) {
      logger.debug(`[TokenValidation] Fresh token detected, retrying...`, {
        tokenAge,
        maxRetries
      });
      
      await new Promise(resolve => setTimeout(resolve, retryDelay));
      
      const retryResult = await this.validateLightInternal(token, payload, req, {
        skipCache,
        maxRetries: maxRetries - 1,
        retryDelay: retryDelay * 2 // Exponential backoff
      });
      
      return {
        ...retryResult,
        metadata: {
          validationLevel: retryResult.metadata?.validationLevel || ValidationLevel.LIGHT,
          cacheHit: retryResult.metadata?.cacheHit || false,
          dbChecked: retryResult.metadata?.dbChecked || false,
          retried: true,
          lockDetected: retryResult.metadata?.lockDetected,
          duration: retryResult.metadata?.duration || 0
        }
      };
    }
    
    // Final fallback - check database directly
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const session = await this.getSessionFromDb(payload.sessionId, tokenHash);
    
    return {
      valid: !!session && session.is_active,
      sessionId: session?.id,
      metadata: {
        validationLevel: ValidationLevel.LIGHT,
        cacheHit: false,
        dbChecked: true,
        lockDetected,
        duration: 0 // Will be set by caller
      }
    };
  }
  
  /**
   * Full validation - complete DB verification (PRIVATE - internal use only)
   */
  private async validateFullInternal(
    token: string,
    payload: any,
    req?: Request
  ): Promise<ValidationResult> {
    const sessionId = payload.sessionId;
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    
    // Always check database for full validation
    const session = await this.getSessionFromDb(sessionId, tokenHash);
    
    if (!session) {
      return {
        valid: false,
        reason: 'SESSION_NOT_FOUND',
        metadata: {
          validationLevel: ValidationLevel.FULL,
          cacheHit: false,
          dbChecked: true,
          duration: 0
        }
      };
    }
    
    if (!session.is_active) {
      return {
        valid: false,
        reason: 'SESSION_INACTIVE',
        metadata: {
          validationLevel: ValidationLevel.FULL,
          cacheHit: false,
          dbChecked: true,
          duration: 0
        }
      };
    }
    
    // Check expiration
    if (session.expires_at && new Date(session.expires_at) <= new Date()) {
      return {
        valid: false,
        reason: 'SESSION_EXPIRED',
        metadata: {
          validationLevel: ValidationLevel.FULL,
          cacheHit: false,
          dbChecked: true,
          duration: 0
        }
      };
    }
    
    return {
      valid: true,
      sessionId: session.id,
      metadata: {
        validationLevel: ValidationLevel.FULL,
        cacheHit: false,
        dbChecked: true,
        duration: 0
      }
    };
  }
  
  /**
   * Verify JWT signature and basic claims
   */
  private async verifyJWT(
    token: string,
    options: { allowExpired?: boolean; clockTolerance?: number } = {}
  ): Promise<{ valid: boolean; payload?: any; reason?: string }> {
    const { allowExpired = false } = options;
    
    try {
      const validation = await verifyAccessToken(token);
      return {
        valid: true,
        payload: validation.payload
      };
    } catch (error: any) {
      // Handle specific JWT errors
      if (error instanceof JWTError) {
        if (error.type === 'EXPIRED' && !allowExpired) {
          return { valid: false, reason: 'TOKEN_EXPIRED' };
        }
        if (error.type === 'INVALID' || error.type === 'MALFORMED') {
          return { valid: false, reason: 'TOKEN_INVALID' };
        }
        if (error.type === 'MISSING_TOKEN') {
          return { valid: false, reason: 'NO_TOKEN' };
        }
      }
      
      // Handle native JWT errors
      if (error.name === 'TokenExpiredError' && !allowExpired) {
        return { valid: false, reason: 'TOKEN_EXPIRED' };
      }
      if (error.name === 'JsonWebTokenError') {
        return { valid: false, reason: 'TOKEN_INVALID' };
      }
      if (error.name === 'NotBeforeError') {
        return { valid: false, reason: 'TOKEN_NOT_ACTIVE' };
      }
      
      return { valid: false, reason: 'JWT_ERROR' };
    }
  }
  
  /**
   * Check if token has been logged out
   */
  private async checkLogoutStatus(tokenHash: string, userId?: string | number): Promise<boolean> {
    try {
      // Check token-specific bypass
      const tokenBypass = SessionService.shouldBypassCacheForUser(undefined as any, tokenHash);
      if (tokenBypass) {
        return true;
      }
      
      // Check user-level bypass (but allow for new tokens)
      if (userId) {
        const userBypass = SessionService.shouldBypassCacheForUser(String(userId), undefined as any);
        if (userBypass) {
          // For user-level bypass, we need to check if this is a fresh token
          // This prevents blocking new logins after logout
          const isVeryFresh = await this.isVeryFreshToken(tokenHash);
          if (!isVeryFresh) {
            return true;
          }
        }
      }
      
      return false;
    } catch (error: any) {
      logger.debug(`[TokenValidation] Error checking logout status`, {
        error: error.message,
        tokenHash: tokenHash.substring(0, 12) + '...'
      });
      return false;
    }
  }
  
  /**
   * Check if token is very fresh (created within last 5 seconds)
   */
  private async isVeryFreshToken(tokenHash: string): Promise<boolean> {
    try {
      // This is a simplified check - in practice, you might want to store
      // token creation timestamps in Redis for more accurate checking
      return false; // Default to false for safety
    } catch {
      return false;
    }
  }
  
  /**
   * Get session from database
   */
  private async getSessionFromDb(sessionId?: string, tokenHash?: string): Promise<any> {
    if (!sessionId) return null;
    
    try {
      const session = await (Session as any).findByPk(sessionId, {
        attributes: ['id', 'is_active', 'expires_at', 'token_hash', 'user_id']
      });
      
      // Validate token hash if provided
      if (session && tokenHash && session.token_hash && session.token_hash !== tokenHash) {
        logger.warn(`[TokenValidation] Token hash mismatch`, {
          sessionId,
          providedHash: tokenHash.substring(0, 12) + '...',
          storedHash: session.token_hash.substring(0, 12) + '...'
        });
        return null;
      }
      
      return session;
    } catch (error: any) {
      logger.error(`[TokenValidation] Error fetching session from DB`, {
        error: error.message,
        sessionId
      });
      return null;
    }
  }
  
  /**
   * Get user data from database
   */
  private async getUserData(userId?: number | string): Promise<any> {
    if (!userId) return null;
    
    try {
      const { User } = await import('../models/index.js');
      const user = await (User as any).findByPk(userId);
      return user;
    } catch (error: any) {
      logger.error(`[TokenValidation] Error fetching user data`, {
        error: error.message,
        userId
      });
      return null;
    }
  }
  
  /**
   * Public convenience methods for validation levels
   */
  async validateFast(token: string, req?: Request): Promise<ValidationResult> {
    return this.validateToken(token, req, { level: ValidationLevel.FAST });
  }
  
  async validateLight(token: string, req?: Request): Promise<ValidationResult> {
    return this.validateToken(token, req, { level: ValidationLevel.LIGHT });
  }
  
  async validateFull(token: string, req?: Request): Promise<ValidationResult> {
    return this.validateToken(token, req, { level: ValidationLevel.FULL });
  }
}

// Export singleton instance
export const tokenValidationService = TokenValidationService.getInstance();