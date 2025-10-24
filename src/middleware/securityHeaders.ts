/**
 * Security Headers Middleware
 * 
 * Adds additional security headers to all API responses
 * Complements Helmet.js with API-specific headers
 */

import { Request, Response, NextFunction } from 'express';
import logger from '../config/logger.js';

/**
 * Add security headers to API responses
 */
export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction): void {
  const isProduction = process.env.NODE_ENV === 'production';
  
  // Prevent caching of sensitive API responses
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  
  // Additional security headers for API responses
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  
  // Permissions Policy - Restrict browser features
  res.setHeader('Permissions-Policy', [
    'camera=()',
    'microphone=()',
    'geolocation=()',
    'interest-cohort=()', // Disable FLoC
    'payment=()',
    'usb=()',
    'magnetometer=()',
    'gyroscope=()',
    'accelerometer=()',
  ].join(', '));
  
  // HSTS in production only (requires HTTPS)
  if (isProduction && process.env.HTTPS === 'true') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  }
  
  // Referrer Policy
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  
  // Cross-Origin Policies
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  
  // Remove server identification
  res.removeHeader('X-Powered-By');
  res.removeHeader('Server');
  
  next();
}

/**
 * Add security headers specifically for authentication endpoints
 */
export function authSecurityHeaders(req: Request, res: Response, next: NextFunction): void {
  // Extra strict caching for auth endpoints
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private, max-age=0, s-maxage=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
  
  // Prevent embedding in iframes
  res.setHeader('X-Frame-Options', 'DENY');
  
  // Clear-Site-Data header for logout (optional, can be added in logout handler)
  if (req.path.includes('/logout')) {
    // Preserve localStorage (theme, language, preferences); only clear cache and cookies
    res.setHeader('Clear-Site-Data', '"cache", "cookies"');
  }
  
  next();
}

/**
 * Log security header violations (for CSP reporting)
 */
export function cspReportHandler(req: Request, res: Response): void {
  try {
    const report = req.body;
    
    logger.warn('[CSP Violation]', {
      documentUri: report['document-uri'],
      violatedDirective: report['violated-directive'],
      blockedUri: report['blocked-uri'],
      sourceFile: report['source-file'],
      lineNumber: report['line-number'],
      columnNumber: report['column-number'],
      userAgent: req.headers['user-agent'],
      timestamp: new Date().toISOString()
    });
    
    res.status(204).end();
  } catch (error) {
    logger.error('[CSP Report] Error processing report:', error);
    res.status(400).json({ error: 'Invalid CSP report' });
  }
}

export default {
  securityHeadersMiddleware,
  authSecurityHeaders,
  cspReportHandler
};
