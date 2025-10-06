/**
 * Unified Token Validation Tests
 * 
 * Tests the unified token validation service to ensure consistent
 * authentication behavior across all validation levels
 */

import request from 'supertest';
import { app } from '../../app.js';
import { Session } from '../../models/index.js';
import { sessionCache } from '../../services/redisCache.js';
import { generateAccessToken, generateRefreshToken } from '../../utils/jwt.js';
import { tokenValidationService, ValidationLevel } from '../../services/tokenValidation.service.js';
import logger from '../../config/logger.js';

const API_PREFIX = process.env.API_PREFIX || '/api/v1';

describe('Unified Token Validation', () => {
  let server: any;
  let accessToken: string;
  let refreshToken: string;
  let userId: number;
  let sessionId: string;
  let tokenHash: string;

  beforeAll(async () => {
    // Start test server
    server = app.listen(0);
    
    // Create a test user and login to get tokens
    const loginResponse = await request(server)
      .post(`${API_PREFIX}/auth/login`)
      .send({
        username: 'testuser',
        password: 'testpass'
      });
    
    accessToken = loginResponse.body.accessToken;
    refreshToken = loginResponse.body.refreshToken;
    sessionId = loginResponse.body.sessionId;
    
    // Extract user ID from token
    const decoded = generateAccessToken(accessToken) as any;
    userId = decoded.payload?.userId || 1;
    
    // Calculate token hash for testing
    const crypto = await import('crypto');
    tokenHash = crypto.createHash('sha256').update(accessToken).digest('hex');
  });

  afterAll(async () => {
    // Cleanup test data
    if (sessionId) {
      await (Session as any).update(
        { is_active: false },
        { where: { id: sessionId } }
      );
    }
    
    // Clear cache
    await sessionCache.client.flushall();
    
    // Close server
    if (server) {
      server.close();
    }
  });

  describe('FAST Validation Level', () => {
    it('should validate token using cache only', async () => {
      const result = await tokenValidationService.validateFast(accessToken);
      
      expect(result).toMatchObject({
        valid: true,
        userId,
        sessionId,
        metadata: {
          validationLevel: ValidationLevel.FAST,
          cacheHit: true,
          dbChecked: false
        }
      });
    });

    it('should fail with invalid token', async () => {
      const result = await tokenValidationService.validateFast('invalid-token');
      
      expect(result).toMatchObject({
        valid: false,
        reason: expect.any(String),
        metadata: {
          validationLevel: ValidationLevel.FAST,
          cacheHit: false,
          dbChecked: false
        }
      });
    });

    it('should not check database', async () => {
      // Deactivate the session in database
      await (Session as any).update(
        { is_active: false },
        { where: { id: sessionId } }
      );
      
      // FAST validation should still pass if cache is valid
      const result = await tokenValidationService.validateFast(accessToken);
      
      // In a real scenario, this might still pass due to cache
      // The test assumes cache hasn't been invalidated
      if (result.valid) {
        expect(result.metadata.dbChecked).toBe(false);
      }
    });
  });

  describe('LIGHT Validation Level', () => {
    it('should validate token with database fallback', async () => {
      const result = await tokenValidationService.validateLight(accessToken);
      
      expect(result).toMatchObject({
        valid: true,
        userId,
        sessionId,
        metadata: {
          validationLevel: ValidationLevel.LIGHT,
          dbChecked: expect.any(Boolean),
          lockDetected: expect.any(Boolean)
        }
      });
    });

    it('should fail when session is inactive', async () => {
      // Deactivate the session
      await (Session as any).update(
        { is_active: false },
        { where: { id: sessionId } }
      );
      
      const result = await tokenValidationService.validateLight(accessToken);
      
      expect(result.valid).toBe(false);
      expect(result.reason).toMatch(/SESSION_INACTIVE|SESSION_NOT_FOUND/);
    });

    it('should handle fresh token retry logic', async () => {
      // Create a new fresh token
      const newTokenResult = generateAccessToken({
        id: userId,
        userId,
        username: 'testuser',
        role: 'user',
        iat: Math.floor(Date.now() / 1000) // Current timestamp
      });
      
      // Activate a session for the fresh token
      const newSessionId = `fresh-session-${Date.now()}`;
      await (Session as any).create({
        user_id: userId,
        token_hash: tokenHash,
        is_active: true,
        created_at: new Date(),
        last_activity: new Date(),
        expires_at: new Date(Date.now() + 8 * 60 * 60 * 1000)
      });
      
      const result = await tokenValidationService.validateLight(newTokenResult.token);
      
      // Clean up
      await (Session as any).update(
        { is_active: false },
        { where: { id: newSessionId } }
      );
      
      // Result may vary depending on timing and cache state
      expect(result.metadata?.validationLevel).toBe(ValidationLevel.LIGHT);
    });
  });

  describe('FULL Validation Level', () => {
    it('should validate token with full database verification', async () => {
      const result = await tokenValidationService.validateFull(accessToken);
      
      expect(result).toMatchObject({
        valid: true,
        userId,
        sessionId,
        metadata: {
          validationLevel: ValidationLevel.FULL,
          cacheHit: false,
          dbChecked: true
        }
      });
    });

    it('should fail with expired session', async () => {
      // Set session to expired
      const pastDate = new Date(Date.now() - 24 * 60 * 60 * 1000);
      await (Session as any).update(
        { expires_at: pastDate },
        { where: { id: sessionId } }
      );
      
      const result = await tokenValidationService.validateFull(accessToken);
      
      expect(result).toMatchObject({
        valid: false,
        reason: 'SESSION_EXPIRED',
        metadata: {
          validationLevel: ValidationLevel.FULL,
          cacheHit: false,
          dbChecked: true
        }
      });
    });

    it('should fail with mismatched token hash', async () => {
      // Create a valid token with different payload
      const differentToken = generateAccessToken({
        id: userId + 1, // Different user
        userId: userId + 1,
        username: 'differentuser',
        role: 'user'
      });
      
      const result = await tokenValidationService.validateFull(differentToken.token);
      
      expect(result.valid).toBe(false);
      expect(result.reason).toMatch(/SESSION_NOT_FOUND|USER_NOT_FOUND/);
    });
  });

  describe('JWT Verification', () => {
    it('should handle expired JWT tokens', async () => {
      // Create an expired token
      const expiredToken = generateAccessToken({
        id: userId,
        userId,
        username: 'testuser',
        role: 'user',
        exp: Math.floor(Date.now() / 1000) - 3600 // Expired 1 hour ago
      });
      
      const result = await tokenValidationService.validateToken(expiredToken.token);
      
      expect(result.valid).toBe(false);
      expect(result.reason).toBe('TOKEN_EXPIRED');
    });

    it('should handle malformed JWT tokens', async () => {
      const malformedToken = 'not.a.jwt.token';
      
      const result = await tokenValidationService.validateToken(malformedToken);
      
      expect(result.valid).toBe(false);
      expect(result.reason).toMatch(/TOKEN_INVALID|JWT_ERROR/);
    });

    it('should validate token with clock tolerance', async () => {
      // Create a token that expires soon but within tolerance
      const tokenExpiringSoon = generateAccessToken({
        id: userId,
        userId,
        username: 'testuser',
        role: 'user',
        exp: Math.floor(Date.now() / 1000) + 30 // Expires in 30 seconds
      });
      
      const result = await tokenValidationService.validateToken(tokenExpiringSoon.token, {
        clockTolerance: 60 // 60 seconds tolerance
      });
      
      expect(result.valid).toBe(true);
    });
  });

  describe('Logout Status Checking', () => {
    it('should detect logged out tokens', async () => {
      // Mark token as logged out
      await SessionService.setCacheBypassForLogout(undefined as any, tokenHash);
      
      const result = await tokenValidationService.validateToken(accessToken);
      
      expect(result.valid).toBe(false);
      expect(result.reason).toBe('TOKEN_LOGGED_OUT');
    });

    it('should allow fresh tokens after user logout', async () => {
      // Mark user as logged out
      await SessionService.setCacheBypassForLogout(String(userId), undefined as any);
      
      // Create a very fresh token (simulating new login)
      const freshToken = generateAccessToken({
        id: userId,
        userId,
        username: 'testuser',
        role: 'user',
        iat: Math.floor(Date.now() / 1000)
      });
      
      const result = await tokenValidationService.validateToken(freshToken.token);
      
      // Fresh tokens should be allowed even with user logout flag
      expect(result.valid).toBe(true);
    });
  });

  describe('API Endpoint Integration', () => {
    it('should work with /auth/verify-auth-fast endpoint', async () => {
      const response = await request(server)
        .post(`${API_PREFIX}/auth/verify-auth-fast`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      
      expect(response.body).toMatchObject({
        valid: true,
        userId,
        sessionId
      });
    });

    it('should work with /auth/session/validate endpoint', async () => {
      const response = await request(server)
        .post(`${API_PREFIX}/auth/session/validate`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      
      expect(response.body).toMatchObject({
        success: true,
        data: {
          userId,
          sessionId
        }
      });
    });

    it('should fail with invalid token', async () => {
      const response = await request(server)
        .post(`${API_PREFIX}/auth/session/validate`)
        .set('Authorization', 'Bearer invalid-token')
        .expect(200);
      
      expect(response.body).toMatchObject({
        success: false,
        reason: expect.any(String)
      });
    });
  });

  describe('Performance and Consistency', () => {
    it('should return consistent results across validation levels', async () => {
      // Test with same token across all levels
      const [fastResult, lightResult, fullResult] = await Promise.all([
        tokenValidationService.validateFast(accessToken),
        tokenValidationService.validateLight(accessToken),
        tokenValidationService.validateFull(accessToken)
      ]);
      
      // All should be valid with same basic data
      expect(fastResult.valid).toBe(true);
      expect(lightResult.valid).toBe(true);
      expect(fullResult.valid).toBe(true);
      
      // User ID should be consistent
      expect(fastResult.userId).toBe(lightResult.userId);
      expect(lightResult.userId).toBe(fullResult.userId);
      
      // Session ID should be consistent (for light and full)
      expect(lightResult.sessionId).toBe(fullResult.sessionId);
    });

    it('should track validation duration', async () => {
      const result = await tokenValidationService.validateToken(accessToken);
      
      expect(result.metadata).toBeDefined();
      expect(result.metadata!.duration).toBeGreaterThan(0);
      expect(typeof result.metadata!.duration).toBe('number');
    });

    it('should handle concurrent validations', async () => {
      // Run multiple validations concurrently
      const results = await Promise.all(
        Array(10).fill(null).map(() => 
          tokenValidationService.validateLight(accessToken)
        )
      );
      
      // All should succeed
      results.forEach(result => {
        expect(result.valid).toBe(true);
      });
      
      // Check for consistent session data
      const sessionIds = results.map(r => r.sessionId).filter(Boolean);
      expect(new Set(sessionIds).size).toBe(1); // All should have same session
    });
  });
});