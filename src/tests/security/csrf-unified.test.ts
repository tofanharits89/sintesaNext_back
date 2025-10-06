/**
 * Unified CSRF Implementation Tests
 * 
 * Tests the end-to-end CSRF flow with the unified implementation
 */

import request from 'supertest';
import { app } from '../../app.js';
import { Session } from '../../models/index.js';
import { sessionCache } from '../../services/redisCache.js';
import { generateAccessToken } from '../../utils/jwt.js';
import logger from '../../config/logger.js';

const API_PREFIX = process.env.API_PREFIX || '/api/v1';

describe('Unified CSRF Implementation', () => {
  let server: any;
  let accessToken: string;
  let refreshToken: string;
  let userId: number;
  let sessionId: string;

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

  describe('CSRF Token Generation', () => {
    it('should generate a CSRF token successfully', async () => {
      const response = await request(server)
        .get(`${API_PREFIX}/csrf-token`)
        .expect(200);

      expect(response.body).toMatchObject({
        success: true,
        expiresIn: expect.any(Number)
      });
      
      expect(response.body.token).toMatch(/^[a-f0-9]{64}$/i);
      
      // Check that cookies are set
      const setCookieHeaders = response.headers['set-cookie'];
      expect(setCookieHeaders).toBeDefined();
      expect(Array.isArray(setCookieHeaders)).toBe(true);
      
      // Should set both XSRF-TOKEN and csrf-token cookies
      const cookieString = setCookieHeaders.join(';');
      expect(cookieString).toContain('XSRF-TOKEN=');
      expect(cookieString).toContain('csrf-token=');
    });

    it('should cache CSRF token in Redis', async () => {
      const response = await request(server)
        .get(`${API_PREFIX}/csrf-token`)
        .expect(200);

      const token = response.body.token;
      
      // Verify token is stored in Redis
      const cacheKey = `csrf:${sessionId}:${userId}`;
      const storedHash = await sessionCache.client.get(cacheKey);
      
      expect(storedHash).toBeDefined();
      
      // Verify hash matches token
      const crypto = await import('crypto');
      const expectedHash = crypto.createHash('sha256').update(token).digest('hex');
      expect(storedHash).toBe(expectedHash);
    });
  });

  describe('CSRF Token Validation', () => {
    let csrfToken: string;

    beforeEach(async () => {
      // Get a fresh CSRF token for each test
      const response = await request(server)
        .get(`${API_PREFIX}/csrf-token`)
        .expect(200);
      
      csrfToken = response.body.token;
    });

    it('should accept requests with valid CSRF token', async () => {
      const response = await request(server)
        .post(`${API_PREFIX}/auth/me`)
        .set('Authorization', `Bearer ${accessToken}`)
        .set('X-CSRF-Token', csrfToken)
        .expect(200);

      expect(response.body).toMatchObject({
        success: true
      });
    });

    it('should reject requests without CSRF token', async () => {
      const response = await request(server)
        .post(`${API_PREFIX}/auth/me`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(403);

      expect(response.body).toMatchObject({
        success: false,
        message: 'Invalid CSRF token',
        code: 'EBADCSRFTOKEN'
      });
    });

    it('should reject requests with invalid CSRF token', async () => {
      const response = await request(server)
        .post(`${API_PREFIX}/auth/me`)
        .set('Authorization', `Bearer ${accessToken}`)
        .set('X-CSRF-Token', 'invalid-token-123')
        .expect(403);

      expect(response.body).toMatchObject({
        success: false,
        message: 'Invalid CSRF token',
        code: 'EBADCSRFTOKEN'
      });
    });

    it('should accept alternative CSRF header names', async () => {
      // Test x-csrf-token (lowercase)
      await request(server)
        .post(`${API_PREFIX}/auth/me`)
        .set('Authorization', `Bearer ${accessToken}`)
        .set('x-csrf-token', csrfToken)
        .expect(200);

      // Test X-XSRF-TOKEN
      await request(server)
        .post(`${API_PREFIX}/auth/me`)
        .set('Authorization', `Bearer ${accessToken}`)
        .set('X-XSRF-TOKEN', csrfToken)
        .expect(200);
    });

    it('should allow safe methods without CSRF token', async () => {
      // GET requests should not require CSRF
      await request(server)
        .get(`${API_PREFIX}/auth/me`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      // HEAD requests should not require CSRF
      await request(server)
        .head(`${API_PREFIX}/auth/me`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      // OPTIONS requests should not require CSRF
      await request(server)
        .options(`${API_PREFIX}/auth/me`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
    });
  });

  describe('CSRF Cache Clearing on Logout', () => {
    it('should clear CSRF tokens on logout', async () => {
      // Get a CSRF token
      const tokenResponse = await request(server)
        .get(`${API_PREFIX}/csrf-token`)
        .expect(200);
      
      const token = tokenResponse.body.token;
      const cacheKey = `csrf:${sessionId}:${userId}`;
      
      // Verify token is in cache
      let storedHash = await sessionCache.client.get(cacheKey);
      expect(storedHash).toBeDefined();
      
      // Logout
      await request(server)
        .post(`${API_PREFIX}/auth/logout`)
        .set('Authorization', `Bearer ${accessToken}`)
        .set('X-CSRF-Token', token)
        .expect(200);
      
      // Verify token is cleared from cache
      storedHash = await sessionCache.client.get(cacheKey);
      expect(storedHash).toBeNull();
    });
  });

  describe('CSRF with Refresh Token', () => {
    it('should not require CSRF for refresh token endpoint', async () => {
      // This should work without CSRF token
      await request(server)
        .post(`${API_PREFIX}/auth/refresh`)
        .send({})
        .set('Cookie', [`refreshToken=${refreshToken}`])
        .expect(200);
    });
  });
});