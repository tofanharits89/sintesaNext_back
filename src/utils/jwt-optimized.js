/**
 * Optimized JWT Utility
 * 
 * Consolidated JWT operations with simplified validation and error handling.
 * Replaces both jwt.js and token-validator.js with a cleaner, more efficient approach.
 */

import jwt from 'jsonwebtoken';
import { promisify } from 'util';

// Environment configuration
const JWT_CONFIG = {
  SECRET: process.env.JWT_SECRET || 'dev-secret-change-me',
  REFRESH_SECRET: process.env.JWT_REFRESH_SECRET || 'dev-refresh-secret-change-me',
  ISSUER: process.env.JWT_ISSUER || 'sintesa-backend',
  AUDIENCE: process.env.JWT_AUDIENCE || 'sintesa-frontend',
  ACCESS_TOKEN_EXPIRY: process.env.JWT_EXPIRES_IN || '8h',
  REFRESH_TOKEN_EXPIRY: process.env.JWT_REFRESH_EXPIRES_IN || '7d'
};

// Promisify jwt methods for better performance
const jwtVerifyAsync = promisify(jwt.verify);
const jwtSignAsync = promisify(jwt.sign);

/**
 * Simplified error types
 */
export const JWT_ERROR_TYPES = {
  MISSING_TOKEN: 'MISSING_TOKEN',
  EXPIRED: 'EXPIRED',
  INVALID: 'INVALID',
  MALFORMED: 'MALFORMED'
};

/**
 * JWT Error class
 */
export class JWTError extends Error {
  constructor(type, message, details = {}) {
    super(message);
    this.name = 'JWTError';
    this.type = type;
    this.details = details;
  }
}

/**
 * Generate access token
 */
export const generateAccessToken = async (user) => {
  try {
    const payload = {
      userId: user.id,
      username: user.username,
      role: user.role || 'user',
      ...(user.fingerprint || user.fpr ? { fpr: user.fingerprint || user.fpr } : {})
    };

    const options = {
      issuer: JWT_CONFIG.ISSUER,
      audience: JWT_CONFIG.AUDIENCE,
      expiresIn: JWT_CONFIG.ACCESS_TOKEN_EXPIRY,
      algorithm: 'HS256'
    };

    const token = await jwtSignAsync(payload, JWT_CONFIG.SECRET, options);
    
    return {
      token,
      expiresIn: JWT_CONFIG.ACCESS_TOKEN_EXPIRY
    };
  } catch (error) {
    throw new JWTError(JWT_ERROR_TYPES.INVALID, `Failed to generate access token: ${error.message}`);
  }
};

/**
 * Generate refresh token
 */
export const generateRefreshToken = async (user) => {
  try {
    const payload = {
      userId: user.id,
      type: 'refresh',
      ...(user.fingerprint || user.fpr ? { fpr: user.fingerprint || user.fpr } : {})
    };

    const options = {
      issuer: JWT_CONFIG.ISSUER,
      audience: JWT_CONFIG.AUDIENCE,
      expiresIn: JWT_CONFIG.REFRESH_TOKEN_EXPIRY,
      algorithm: 'HS256'
    };

    const token = await jwtSignAsync(payload, JWT_CONFIG.REFRESH_SECRET, options);
    
    return {
      token,
      expiresIn: JWT_CONFIG.REFRESH_TOKEN_EXPIRY
    };
  } catch (error) {
    throw new JWTError(JWT_ERROR_TYPES.INVALID, `Failed to generate refresh token: ${error.message}`);
  }
};

/**
 * Verify access token
 */
export const verifyAccessToken = async (token) => {
  try {
    if (!token || typeof token !== 'string') {
      throw new JWTError(JWT_ERROR_TYPES.MISSING_TOKEN, 'Token is missing or invalid');
    }

    const options = {
      issuer: JWT_CONFIG.ISSUER,
      audience: JWT_CONFIG.AUDIENCE,
      algorithms: ['HS256']
    };

    const decoded = await jwtVerifyAsync(token, JWT_CONFIG.SECRET, options);
    
    // Validate required claims
    if (!decoded.userId || !decoded.username) {
      throw new JWTError(JWT_ERROR_TYPES.INVALID, 'Token missing required claims');
    }

    return {
      valid: true,
      payload: decoded,
      user: {
        id: decoded.userId,
        username: decoded.username,
        role: decoded.role || 'user'
      }
    };
  } catch (error) {
    if (error instanceof JWTError) {
      throw error;
    }

    let errorType = JWT_ERROR_TYPES.INVALID;
    let errorMessage = 'Invalid token';

    if (error.name === 'TokenExpiredError') {
      errorType = JWT_ERROR_TYPES.EXPIRED;
      errorMessage = 'Token has expired';
    } else if (error.name === 'JsonWebTokenError') {
      errorType = JWT_ERROR_TYPES.MALFORMED;
      errorMessage = 'Malformed token';
    }

    throw new JWTError(errorType, errorMessage, { originalError: error.message });
  }
};

/**
 * Verify refresh token
 */
export const verifyRefreshToken = async (token) => {
  try {
    if (!token || typeof token !== 'string') {
      throw new JWTError(JWT_ERROR_TYPES.MISSING_TOKEN, 'Refresh token is missing or invalid');
    }

    const options = {
      issuer: JWT_CONFIG.ISSUER,
      audience: JWT_CONFIG.AUDIENCE,
      algorithms: ['HS256']
    };

    const decoded = await jwtVerifyAsync(token, JWT_CONFIG.REFRESH_SECRET, options);
    
    // Validate it's a refresh token
    if (decoded.type !== 'refresh') {
      throw new JWTError(JWT_ERROR_TYPES.INVALID, 'Token is not a refresh token');
    }

    if (!decoded.userId) {
      throw new JWTError(JWT_ERROR_TYPES.INVALID, 'Refresh token missing required claims');
    }

    return {
      valid: true,
      payload: decoded,
      userId: decoded.userId
    };
  } catch (error) {
    if (error instanceof JWTError) {
      throw error;
    }

    let errorType = JWT_ERROR_TYPES.INVALID;
    let errorMessage = 'Invalid refresh token';

    if (error.name === 'TokenExpiredError') {
      errorType = JWT_ERROR_TYPES.EXPIRED;
      errorMessage = 'Refresh token has expired';
    } else if (error.name === 'JsonWebTokenError') {
      errorType = JWT_ERROR_TYPES.MALFORMED;
      errorMessage = 'Malformed refresh token';
    }

    throw new JWTError(errorType, errorMessage, { originalError: error.message });
  }
};

/**
 * Decode token without verification (for debugging)
 */
export const decodeToken = (token) => {
  try {
    return jwt.decode(token);
  } catch (error) {
    return null;
  }
};

/**
 * Extract token from request (header, cookies, query)
 */
export const extractToken = (req) => {
  // Try Authorization header first
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return {
      token: authHeader.substring(7),
      source: 'header'
    };
  }

  // Try cookies (simplified to only check accessToken)
  if (req.cookies && req.cookies.accessToken) {
    return {
      token: req.cookies.accessToken,
      source: 'cookie'
    };
  }

  // Try query parameter as last resort
  if (req.query && req.query.token) {
    return {
      token: req.query.token,
      source: 'query'
    };
  }

  return {
    token: null,
    source: null
  };
};

/**
 * Validate token from request
 */
export const validateTokenFromRequest = async (req) => {
  try {
    const { token, source } = extractToken(req);
    
    if (!token) {
      return {
        valid: false,
        error: 'No authentication token found',
        type: JWT_ERROR_TYPES.MISSING_TOKEN
      };
    }

    const validation = await verifyAccessToken(token);
    
    return {
      ...validation,
      source,
      token
    };
  } catch (error) {
    return {
      valid: false,
      error: error.message,
      type: error.type || JWT_ERROR_TYPES.INVALID
    };
  }
};

/**
 * Generate token pair (access + refresh)
 */
export const generateTokenPair = async (user) => {
  try {
    const [accessToken, refreshToken] = await Promise.all([
      generateAccessToken(user),
      generateRefreshToken(user)
    ]);

    return {
      accessToken: accessToken.token,
      refreshToken: refreshToken.token,
      expiresIn: accessToken.expiresIn
    };
  } catch (error) {
    throw new JWTError(JWT_ERROR_TYPES.INVALID, `Failed to generate token pair: ${error.message}`);
  }
};

/**
 * Refresh access token using refresh token
 */
export const refreshAccessToken = async (refreshToken, getUserById) => {
  try {
    // Verify refresh token
    const refreshValidation = await verifyRefreshToken(refreshToken);
    
    if (!refreshValidation.valid) {
      throw new JWTError(JWT_ERROR_TYPES.INVALID, 'Invalid refresh token');
    }

    // Get user data (this should be provided by the caller to avoid database dependency)
    if (!getUserById || typeof getUserById !== 'function') {
      throw new JWTError(JWT_ERROR_TYPES.INVALID, 'User data provider not available');
    }

    const user = await getUserById(refreshValidation.userId);
    if (!user) {
      throw new JWTError(JWT_ERROR_TYPES.INVALID, 'User not found');
    }

    // Generate new access token
    const newAccessToken = await generateAccessToken(user);
    
    return {
      success: true,
      accessToken: newAccessToken.token,
      expiresIn: newAccessToken.expiresIn,
      user: {
        id: user.id,
        username: user.username,
        role: user.role
      }
    };
  } catch (error) {
    return {
      success: false,
      error: error.message,
      type: error.type || JWT_ERROR_TYPES.INVALID
    };
  }
};

// Default export with all functions
export default {
  generateAccessToken,
  generateRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  decodeToken,
  extractToken,
  validateTokenFromRequest,
  generateTokenPair,
  refreshAccessToken,
  JWT_ERROR_TYPES,
  JWTError
};