/**
 * Token Validation Utilities
 * 
 * Comprehensive JWT token validation with enhanced error handling,
 * debugging capabilities, and security checks.
 */

import jwt from 'jsonwebtoken';
import { promisify } from 'util';

// Environment configuration
const JWT_CONFIG = {
  SECRET: process.env.JWT_SECRET || 'dev-secret-change-me',
  ISSUER: process.env.JWT_ISSUER || 'sintesa-backend',
  AUDIENCE: process.env.JWT_AUDIENCE || 'sintesa-frontend',
  ACCESS_TOKEN_EXPIRY: process.env.JWT_ACCESS_EXPIRY || '15m',
  REFRESH_TOKEN_EXPIRY: process.env.JWT_REFRESH_EXPIRY || '7d'
};

// Promisify jwt methods for async/await usage
const jwtVerifyAsync = promisify(jwt.verify);
const jwtSignAsync = promisify(jwt.sign);

/**
 * Enhanced logging for token operations
 */
const tokenLog = {
  info: (msg, data) => {
    if (process.env.NODE_ENV === 'development') {
      console.log(`🔐 [TOKEN-VALIDATOR] ${msg}`, data ? JSON.stringify(data, null, 2) : '');
    }
  },
  warn: (msg, data) => {
    console.log(`⚠️  [TOKEN-VALIDATOR] ${msg}`, data ? JSON.stringify(data, null, 2) : '');
  },
  error: (msg, data) => {
    console.log(`❌ [TOKEN-VALIDATOR] ${msg}`, data ? JSON.stringify(data, null, 2) : '');
  },
  success: (msg, data) => {
    if (process.env.NODE_ENV === 'development') {
      console.log(`✅ [TOKEN-VALIDATOR] ${msg}`, data ? JSON.stringify(data, null, 2) : '');
    }
  }
};

/**
 * Token validation error types
 */
export const TOKEN_ERROR_TYPES = {
  MISSING_TOKEN: 'MISSING_TOKEN',
  INVALID_FORMAT: 'INVALID_FORMAT',
  EXPIRED: 'EXPIRED',
  INVALID_SIGNATURE: 'INVALID_SIGNATURE',
  INVALID_ISSUER: 'INVALID_ISSUER',
  INVALID_AUDIENCE: 'INVALID_AUDIENCE',
  MALFORMED: 'MALFORMED',
  NOT_BEFORE: 'NOT_BEFORE',
  MISSING_CLAIMS: 'MISSING_CLAIMS',
  INVALID_CLAIMS: 'INVALID_CLAIMS',
  VERIFICATION_FAILED: 'VERIFICATION_FAILED'
};

/**
 * Create a detailed token validation error
 */
export class TokenValidationError extends Error {
  constructor(type, message, details = {}) {
    super(message);
    this.name = 'TokenValidationError';
    this.type = type;
    this.details = details;
    this.timestamp = new Date().toISOString();
  }
}

/**
 * Decode JWT token without verification (for debugging)
 */
export function decodeTokenUnsafe(token) {
  try {
    if (!token || typeof token !== 'string') {
      return {
        valid: false,
        error: 'Token is missing or not a string',
        type: TOKEN_ERROR_TYPES.MISSING_TOKEN
      };
    }
    
    const parts = token.split('.');
    if (parts.length !== 3) {
      return {
        valid: false,
        error: `Invalid JWT structure - expected 3 parts, got ${parts.length}`,
        type: TOKEN_ERROR_TYPES.INVALID_FORMAT
      };
    }
    
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
    
    const now = Math.floor(Date.now() / 1000);
    const isExpired = payload.exp ? now > payload.exp : false;
    const isNotYetValid = payload.nbf ? now < payload.nbf : false;
    const timeToExpiry = payload.exp ? payload.exp - now : null;
    const timeSinceIssued = payload.iat ? now - payload.iat : null;
    
    return {
      valid: true,
      header,
      payload,
      timing: {
        isExpired,
        isNotYetValid,
        expiresAt: payload.exp ? new Date(payload.exp * 1000).toISOString() : null,
        issuedAt: payload.iat ? new Date(payload.iat * 1000).toISOString() : null,
        notBefore: payload.nbf ? new Date(payload.nbf * 1000).toISOString() : null,
        timeToExpirySeconds: timeToExpiry,
        timeToExpiryMinutes: timeToExpiry ? Math.floor(timeToExpiry / 60) : null,
        timeSinceIssuedSeconds: timeSinceIssued,
        timeSinceIssuedMinutes: timeSinceIssued ? Math.floor(timeSinceIssued / 60) : null
      }
    };
  } catch (error) {
    return {
      valid: false,
      error: `Failed to decode JWT: ${error.message}`,
      type: TOKEN_ERROR_TYPES.MALFORMED
    };
  }
}

/**
 * Validate required claims in JWT payload
 */
function validateRequiredClaims(payload, requiredClaims = ['id', 'username']) {
  const missingClaims = [];
  const invalidClaims = [];
  
  for (const claim of requiredClaims) {
    if (!(claim in payload)) {
      missingClaims.push(claim);
    } else if (payload[claim] === null || payload[claim] === undefined || payload[claim] === '') {
      invalidClaims.push(claim);
    }
  }
  
  return {
    valid: missingClaims.length === 0 && invalidClaims.length === 0,
    missingClaims,
    invalidClaims
  };
}

/**
 * Comprehensive token validation
 */
export async function validateToken(token, options = {}) {
  const startTime = Date.now();
  
  try {
    // Step 1: Basic token checks
    if (!token || typeof token !== 'string') {
      throw new TokenValidationError(
        TOKEN_ERROR_TYPES.MISSING_TOKEN,
        'Token is missing or not a string',
        { provided: typeof token }
      );
    }
    
    tokenLog.info('Starting token validation', {
      tokenLength: token.length,
      tokenPrefix: token.substring(0, 20) + '...',
      options
    });
    
    // Step 2: Decode token for initial analysis
    const decoded = decodeTokenUnsafe(token);
    if (!decoded.valid) {
      throw new TokenValidationError(
        decoded.type,
        decoded.error,
        { decodingError: true }
      );
    }
    
    tokenLog.info('Token decoded successfully', {
      header: decoded.header,
      payloadPreview: {
        userId: decoded.payload.userId,
        username: decoded.payload.username,
        role: decoded.payload.role,
        issuer: decoded.payload.iss,
        audience: decoded.payload.aud
      },
      timing: decoded.timing
    });
    
    // Step 3: Check expiration before verification
    if (decoded.timing.isExpired) {
      throw new TokenValidationError(
        TOKEN_ERROR_TYPES.EXPIRED,
        'Token has expired',
        {
          expiresAt: decoded.timing.expiresAt,
          expiredSecondsAgo: Math.abs(decoded.timing.timeToExpirySeconds)
        }
      );
    }
    
    // Step 4: Check not-before claim
    if (decoded.timing.isNotYetValid) {
      throw new TokenValidationError(
        TOKEN_ERROR_TYPES.NOT_BEFORE,
        'Token is not yet valid',
        {
          notBefore: decoded.timing.notBefore,
          secondsUntilValid: decoded.payload.nbf - Math.floor(Date.now() / 1000)
        }
      );
    }
    
    // Step 5: Verify token signature and claims
    const verifyOptions = {
      issuer: options.issuer || JWT_CONFIG.ISSUER,
      audience: options.audience || JWT_CONFIG.AUDIENCE,
      algorithms: ['HS256'],
      clockTolerance: 30 // 30 seconds clock tolerance
    };
    
    tokenLog.info('Verifying token signature and claims', verifyOptions);
    
    let verified;
    try {
      verified = await jwtVerifyAsync(token, JWT_CONFIG.SECRET, verifyOptions);
    } catch (jwtError) {
      let errorType = TOKEN_ERROR_TYPES.VERIFICATION_FAILED;
      let errorMessage = jwtError.message;
      
      // Map specific JWT errors to our error types
      if (jwtError.name === 'TokenExpiredError') {
        errorType = TOKEN_ERROR_TYPES.EXPIRED;
        errorMessage = 'Token has expired';
      } else if (jwtError.name === 'JsonWebTokenError') {
        if (jwtError.message.includes('invalid signature')) {
          errorType = TOKEN_ERROR_TYPES.INVALID_SIGNATURE;
          errorMessage = 'Invalid token signature';
        } else if (jwtError.message.includes('invalid issuer')) {
          errorType = TOKEN_ERROR_TYPES.INVALID_ISSUER;
          errorMessage = 'Invalid token issuer';
        } else if (jwtError.message.includes('invalid audience')) {
          errorType = TOKEN_ERROR_TYPES.INVALID_AUDIENCE;
          errorMessage = 'Invalid token audience';
        } else {
          errorType = TOKEN_ERROR_TYPES.MALFORMED;
          errorMessage = 'Malformed token';
        }
      } else if (jwtError.name === 'NotBeforeError') {
        errorType = TOKEN_ERROR_TYPES.NOT_BEFORE;
        errorMessage = 'Token not active yet';
      }
      
      throw new TokenValidationError(errorType, errorMessage, {
        jwtErrorName: jwtError.name,
        jwtErrorMessage: jwtError.message,
        verifyOptions
      });
    }
    
    // Step 6: Validate required claims
    const requiredClaims = options.requiredClaims || ['userId', 'username'];
    const claimsValidation = validateRequiredClaims(verified, requiredClaims);
    
    if (!claimsValidation.valid) {
      throw new TokenValidationError(
        claimsValidation.missingClaims.length > 0 ? TOKEN_ERROR_TYPES.MISSING_CLAIMS : TOKEN_ERROR_TYPES.INVALID_CLAIMS,
        'Token missing or has invalid required claims',
        {
          missingClaims: claimsValidation.missingClaims,
          invalidClaims: claimsValidation.invalidClaims,
          requiredClaims
        }
      );
    }
    
    // Step 7: Additional custom validations
    if (options.customValidator && typeof options.customValidator === 'function') {
      const customValidation = await options.customValidator(verified);
      if (!customValidation.valid) {
        throw new TokenValidationError(
          TOKEN_ERROR_TYPES.INVALID_CLAIMS,
          customValidation.error || 'Custom validation failed',
          customValidation.details || {}
        );
      }
    }
    
    const validationTime = Date.now() - startTime;
    
    tokenLog.success('Token validation successful', {
      userId: verified.userId,
      username: verified.username,
      role: verified.role,
      validationTimeMs: validationTime,
      expiresAt: new Date(verified.exp * 1000).toISOString(),
      timeToExpiryMinutes: Math.floor((verified.exp - Date.now() / 1000) / 60)
    });
    
    return {
      valid: true,
      payload: verified,
      user: {
        id: verified.userId,
        username: verified.username,
        role: verified.role
      },
      timing: {
        issuedAt: new Date(verified.iat * 1000).toISOString(),
        expiresAt: new Date(verified.exp * 1000).toISOString(),
        timeToExpirySeconds: verified.exp - Math.floor(Date.now() / 1000),
        timeToExpiryMinutes: Math.floor((verified.exp - Date.now() / 1000) / 60)
      },
      validationTime: validationTime
    };
    
  } catch (error) {
    const validationTime = Date.now() - startTime;
    
    if (error instanceof TokenValidationError) {
      tokenLog.error('Token validation failed', {
        type: error.type,
        message: error.message,
        details: error.details,
        validationTimeMs: validationTime
      });
      
      return {
        valid: false,
        error: error.message,
        type: error.type,
        details: error.details,
        validationTime: validationTime
      };
    } else {
      tokenLog.error('Unexpected validation error', {
        error: error.message,
        stack: error.stack?.split('\n').slice(0, 5),
        validationTimeMs: validationTime
      });
      
      return {
        valid: false,
        error: 'Internal validation error',
        type: TOKEN_ERROR_TYPES.VERIFICATION_FAILED,
        details: { originalError: error.message },
        validationTime: validationTime
      };
    }
  }
}

/**
 * Generate access token with enhanced options
 */
export async function generateAccessToken(user, options = {}) {
  try {
    const payload = {
      userId: user.id,
      username: user.username,
      role: user.role,
      iss: options.issuer || JWT_CONFIG.ISSUER,
      aud: options.audience || JWT_CONFIG.AUDIENCE,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + (options.expiresInSeconds || parseExpiry(JWT_CONFIG.ACCESS_TOKEN_EXPIRY))
    };
    
    // Add custom claims if provided
    if (options.customClaims) {
      Object.assign(payload, options.customClaims);
    }
    
    const token = await jwtSignAsync(payload, JWT_CONFIG.SECRET, {
      algorithm: 'HS256'
    });
    
    tokenLog.success('Access token generated', {
      userId: user.id,
      username: user.username,
      role: user.role,
      expiresAt: new Date(payload.exp * 1000).toISOString(),
      tokenLength: token.length
    });
    
    return {
      token,
      payload,
      expiresAt: new Date(payload.exp * 1000).toISOString(),
      expiresInSeconds: payload.exp - payload.iat
    };
    
  } catch (error) {
    tokenLog.error('Failed to generate access token', {
      error: error.message,
      userId: user.id,
      username: user.username
    });
    
    throw new Error(`Token generation failed: ${error.message}`);
  }
}

/**
 * Generate refresh token
 */
export async function generateRefreshToken(user, options = {}) {
  try {
    const payload = {
      userId: user.id,
      type: 'refresh',
      iss: options.issuer || JWT_CONFIG.ISSUER,
      aud: options.audience || JWT_CONFIG.AUDIENCE,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + (options.expiresInSeconds || parseExpiry(JWT_CONFIG.REFRESH_TOKEN_EXPIRY))
    };
    
    const token = await jwtSignAsync(payload, JWT_CONFIG.SECRET, {
      algorithm: 'HS256'
    });
    
    tokenLog.success('Refresh token generated', {
      userId: user.id,
      expiresAt: new Date(payload.exp * 1000).toISOString(),
      tokenLength: token.length
    });
    
    return {
      token,
      payload,
      expiresAt: new Date(payload.exp * 1000).toISOString(),
      expiresInSeconds: payload.exp - payload.iat
    };
    
  } catch (error) {
    tokenLog.error('Failed to generate refresh token', {
      error: error.message,
      userId: user.id
    });
    
    throw new Error(`Refresh token generation failed: ${error.message}`);
  }
}

/**
 * Parse expiry string to seconds
 */
function parseExpiry(expiry) {
  if (typeof expiry === 'number') return expiry;
  
  const match = expiry.match(/^(\d+)([smhd])$/);
  if (!match) return 900; // Default 15 minutes
  
  const [, value, unit] = match;
  const multipliers = { s: 1, m: 60, h: 3600, d: 86400 };
  
  return parseInt(value) * multipliers[unit];
}

/**
 * Validate token from various sources (header, cookie, query)
 */
export async function extractAndValidateToken(req, options = {}) {
  let token = null;
  let source = null;
  
  // Try Authorization header first
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.substring(7);
    source = 'header';
  }
  
  // Try cookies if no header token
  if (!token && req.cookies) {
    const cookieNames = ['accessToken', 'access_token', 'authToken', 'auth_token', 'token'];
    for (const name of cookieNames) {
      if (req.cookies[name]) {
        token = req.cookies[name];
        source = `cookie:${name}`;
        break;
      }
    }
  }
  
  // Try query parameter as last resort
  if (!token && req.query && req.query.token) {
    token = req.query.token;
    source = 'query';
  }
  
  if (!token) {
    return {
      valid: false,
      error: 'No authentication token found',
      type: TOKEN_ERROR_TYPES.MISSING_TOKEN,
      source: null
    };
  }
  
  const validation = await validateToken(token, options);
  
  return {
    ...validation,
    source,
    token: validation.valid ? token : null
  };
}

/**
 * Token blacklist for revoked tokens (in-memory for demo)
 * In production, use Redis or database
 */
const tokenBlacklist = new Set();

/**
 * Add token to blacklist
 */
export function revokeToken(token) {
  try {
    const decoded = decodeTokenUnsafe(token);
    if (decoded.valid && decoded.payload.jti) {
      tokenBlacklist.add(decoded.payload.jti);
      tokenLog.info('Token revoked', { jti: decoded.payload.jti });
      return true;
    }
    return false;
  } catch (error) {
    tokenLog.error('Failed to revoke token', { error: error.message });
    return false;
  }
}

/**
 * Check if token is blacklisted
 */
export function isTokenRevoked(token) {
  try {
    const decoded = decodeTokenUnsafe(token);
    if (decoded.valid && decoded.payload.jti) {
      return tokenBlacklist.has(decoded.payload.jti);
    }
    return false;
  } catch (error) {
    return false;
  }
}

/**
 * Refresh access token using refresh token
 */
export async function refreshAccessToken(refreshToken, options = {}) {
  try {
    // Validate refresh token
    const validation = await validateToken(refreshToken, {
      ...options,
      requiredClaims: ['userId', 'type']
    });
    
    if (!validation.valid) {
      throw new TokenValidationError(
        validation.type,
        'Invalid refresh token: ' + validation.error,
        validation.details
      );
    }
    
    if (validation.payload.type !== 'refresh') {
      throw new TokenValidationError(
        TOKEN_ERROR_TYPES.INVALID_CLAIMS,
        'Token is not a refresh token',
        { tokenType: validation.payload.type }
      );
    }
    
    // Check if refresh token is revoked
    if (isTokenRevoked(refreshToken)) {
      throw new TokenValidationError(
        TOKEN_ERROR_TYPES.INVALID_TOKEN,
        'Refresh token has been revoked',
        { revoked: true }
      );
    }
    
    // Generate new access token
    const user = {
      id: validation.payload.userId,
      username: validation.payload.username || 'unknown',
      role: validation.payload.role || 'user'
    };
    
    const newAccessToken = await generateAccessToken(user, options);
    
    tokenLog.success('Access token refreshed', {
      userId: user.id,
      username: user.username,
      newTokenLength: newAccessToken.token.length
    });
    
    return {
      success: true,
      accessToken: newAccessToken.token,
      expiresAt: newAccessToken.expiresAt,
      user
    };
    
  } catch (error) {
    tokenLog.error('Failed to refresh access token', {
      error: error.message,
      type: error.type || 'unknown'
    });
    
    return {
      success: false,
      error: error.message,
      type: error.type || TOKEN_ERROR_TYPES.VERIFICATION_FAILED
    };
  }
}

/**
 * Comprehensive token health check
 */
export function getTokenHealth(token) {
  const decoded = decodeTokenUnsafe(token);
  
  if (!decoded.valid) {
    return {
      healthy: false,
      status: 'invalid',
      error: decoded.error,
      type: decoded.type
    };
  }
  
  const now = Math.floor(Date.now() / 1000);
  const timeToExpiry = decoded.payload.exp - now;
  const timeSinceIssued = now - decoded.payload.iat;
  
  let status = 'healthy';
  let warnings = [];
  
  if (decoded.timing.isExpired) {
    status = 'expired';
  } else if (timeToExpiry < 300) { // Less than 5 minutes
    status = 'expiring_soon';
    warnings.push('Token expires in less than 5 minutes');
  } else if (timeToExpiry < 900) { // Less than 15 minutes
    status = 'expiring';
    warnings.push('Token expires in less than 15 minutes');
  }
  
  if (timeSinceIssued > 86400) { // More than 24 hours old
    warnings.push('Token is more than 24 hours old');
  }
  
  if (isTokenRevoked(token)) {
    status = 'revoked';
    warnings.push('Token has been revoked');
  }
  
  return {
    healthy: status === 'healthy' || status === 'expiring' || status === 'expiring_soon',
    status,
    warnings,
    timing: decoded.timing,
    payload: {
      userId: decoded.payload.userId,
      username: decoded.payload.username,
      role: decoded.payload.role,
      issuer: decoded.payload.iss,
      audience: decoded.payload.aud
    }
  };
}

export default {
  validateToken,
  generateAccessToken,
  generateRefreshToken,
  decodeTokenUnsafe,
  extractAndValidateToken,
  refreshAccessToken,
  revokeToken,
  isTokenRevoked,
  getTokenHealth,
  TOKEN_ERROR_TYPES,
  TokenValidationError
};