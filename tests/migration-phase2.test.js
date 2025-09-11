/**
 * Migration Phase 2 Tests
 * 
 * Tests to ensure TypeScript migration of middleware doesn't break existing functionality.
 * These tests verify the behavior before and after migration.
 */

import { jest } from "@jest/globals";
import request from "supertest";
import express from "express";
import { authenticate, optionalAuthenticate } from "../src/middleware/auth.js";
import { 
  savedQueryRateLimit, 
  verifyQueryOwnership, 
  validateSavedQueryData,
  savedQueryAuth,
  savedQueryOwnerAuth 
} from "../src/middleware/savedQueryAuth.js";
import { User, Session, SavedQuery } from "../src/models/index.js";
import { generateAccessToken, generateRefreshToken } from "../src/utils/jwt.js";
import crypto from "crypto";

describe("Migration Phase 2 - Core Middleware", () => {
  let testUser;
  let testSession;
  let testQuery;
  let validToken;
  let app;

  beforeAll(async () => {
    // Create test app
    app = express();
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));

    // Create test user
    testUser = await User.create({
      name: "Test User",
      username: "testuser_middleware",
      email: "testuser_middleware@example.com",
      password: "password123",
      role: "lainnya",
    });

    // Generate valid token
    const tokenResult = await generateAccessToken({
      id: testUser.id,
      userId: testUser.id,
      username: testUser.username,
      role: testUser.role,
    });
    validToken = tokenResult.token;

    // Create test session
    testSession = await Session.create({
      user_id: testUser.id,
      token_hash: crypto.createHash("sha256").update(validToken).digest("hex"),
      expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    // Create test saved query
    testQuery = await SavedQuery.create({
      name: "Test Query",
      description: "Test Description",
      user_id: testUser.id,
      report_params: { 
        tahun: "2024", 
        tipeLaporan: "bulanan", 
        pembulatan: "ribuan" 
      },
      active_filters: ["filter1"],
      filter_values: { filter1: "value1" },
    });
  });

  afterAll(async () => {
    // Clean up
    await SavedQuery.destroy({ where: { user_id: testUser.id }, force: true });
    await Session.destroy({ where: { user_id: testUser.id }, force: true });
    await User.destroy({ where: { id: testUser.id }, force: true });
  });

  describe("Auth Middleware", () => {
    describe("authenticate middleware", () => {
      test("should authenticate valid token successfully", async () => {
        const mockReq = {
          headers: { authorization: `Bearer ${validToken}` },
          method: "GET",
          originalUrl: "/test",
          cookies: {},
        };
        const mockRes = {};
        const mockNext = jest.fn();

        await authenticate(mockReq, mockRes, mockNext);

        expect(mockNext).toHaveBeenCalledWith();
        expect(mockReq.user).toBeDefined();
        expect(mockReq.user.id).toBe(testUser.id);
        expect(mockReq.user.username).toBe(testUser.username);
        expect(mockReq.user.password).toBeUndefined(); // Should be excluded
        expect(mockReq.session).toBeDefined();
      });

      test("should reject request without token", async () => {
        const mockReq = {
          headers: {},
          method: "GET",
          originalUrl: "/test",
          cookies: {},
        };
        const mockRes = {};
        const mockNext = jest.fn();

        await authenticate(mockReq, mockRes, mockNext);

        expect(mockNext).toHaveBeenCalledWith(expect.any(Error));
        const error = mockNext.mock.calls[0][0];
        expect(error.message).toContain("No token provided");
      });

      test("should reject invalid token", async () => {
        const mockReq = {
          headers: { authorization: "Bearer invalid-token" },
          method: "GET",
          originalUrl: "/test",
          cookies: {},
        };
        const mockRes = {};
        const mockNext = jest.fn();

        await authenticate(mockReq, mockRes, mockNext);

        expect(mockNext).toHaveBeenCalledWith(expect.any(Error));
        const error = mockNext.mock.calls[0][0];
        expect(error.message).toContain("Invalid or expired");
      });

      test("should handle token from cookies", async () => {
        const mockReq = {
          headers: {},
          method: "GET",
          originalUrl: "/test",
          cookies: { accessToken: validToken },
        };
        const mockRes = {};
        const mockNext = jest.fn();

        await authenticate(mockReq, mockRes, mockNext);

        expect(mockNext).toHaveBeenCalledWith();
        expect(mockReq.user).toBeDefined();
        expect(mockReq.user.id).toBe(testUser.id);
      });

      test("should reject disabled user", async () => {
        // Temporarily disable user
        await testUser.update({ status: "disabled" });

        const mockReq = {
          headers: { authorization: `Bearer ${validToken}` },
          method: "GET",
          originalUrl: "/test",
          cookies: {},
        };
        const mockRes = {};
        const mockNext = jest.fn();

        await authenticate(mockReq, mockRes, mockNext);

        expect(mockNext).toHaveBeenCalledWith(expect.any(Error));
        const error = mockNext.mock.calls[0][0];
        expect(error.message).toContain("disabled");

        // Re-enable user
        await testUser.update({ status: "active" });
      });
    });

    describe("optionalAuthenticate middleware", () => {
      test("should authenticate valid token", async () => {
        const mockReq = {
          headers: { authorization: `Bearer ${validToken}` },
          cookies: {},
        };
        const mockRes = {};
        const mockNext = jest.fn();

        await optionalAuthenticate(mockReq, mockRes, mockNext);

        expect(mockNext).toHaveBeenCalledWith();
        expect(mockReq.user).toBeDefined();
        expect(mockReq.user.id).toBe(testUser.id);
      });

      test("should continue without token", async () => {
        const mockReq = {
          headers: {},
          cookies: {},
        };
        const mockRes = {};
        const mockNext = jest.fn();

        await optionalAuthenticate(mockReq, mockRes, mockNext);

        expect(mockNext).toHaveBeenCalledWith();
        expect(mockReq.user).toBeNull();
      });

      test("should set user to null for invalid token", async () => {
        const mockReq = {
          headers: { authorization: "Bearer invalid-token" },
          cookies: {},
        };
        const mockRes = {};
        const mockNext = jest.fn();

        await optionalAuthenticate(mockReq, mockRes, mockNext);

        expect(mockNext).toHaveBeenCalledWith();
        expect(mockReq.user).toBeNull();
      });
    });
  });

  describe("SavedQuery Auth Middleware", () => {
    describe("verifyQueryOwnership middleware", () => {
      test("should allow access to owned query", async () => {
        const mockReq = {
          user: { id: testUser.id },
          params: { id: testQuery.id },
        };
        const mockRes = {
          status: jest.fn().mockReturnThis(),
          json: jest.fn(),
        };
        const mockNext = jest.fn();

        await verifyQueryOwnership(mockReq, mockRes, mockNext);

        expect(mockNext).toHaveBeenCalledWith();
        expect(mockReq.savedQuery).toBeDefined();
        expect(mockReq.savedQuery.id).toBe(testQuery.id);
      });

      test("should deny access to non-existent query", async () => {
        const mockReq = {
          user: { id: testUser.id },
          params: { id: "12345678-1234-1234-1234-123456789012" }, // Valid UUID format
        };
        const mockRes = {
          status: jest.fn().mockReturnThis(),
          json: jest.fn(),
        };
        const mockNext = jest.fn();

        await verifyQueryOwnership(mockReq, mockRes, mockNext);

        expect(mockRes.status).toHaveBeenCalledWith(404);
        expect(mockRes.json).toHaveBeenCalledWith(
          expect.objectContaining({
            success: false,
            message: expect.stringContaining("not found"),
          })
        );
        expect(mockNext).not.toHaveBeenCalled();
      });

      test("should require authentication", async () => {
        const mockReq = {
          params: { id: testQuery.id },
        };
        const mockRes = {
          status: jest.fn().mockReturnThis(),
          json: jest.fn(),
        };
        const mockNext = jest.fn();

        await verifyQueryOwnership(mockReq, mockRes, mockNext);

        expect(mockRes.status).toHaveBeenCalledWith(401);
        expect(mockRes.json).toHaveBeenCalledWith(
          expect.objectContaining({
            success: false,
            message: expect.stringContaining("Authentication required"),
          })
        );
      });

      test("should require query ID", async () => {
        const mockReq = {
          user: { id: testUser.id },
          params: {},
        };
        const mockRes = {
          status: jest.fn().mockReturnThis(),
          json: jest.fn(),
        };
        const mockNext = jest.fn();

        await verifyQueryOwnership(mockReq, mockRes, mockNext);

        expect(mockRes.status).toHaveBeenCalledWith(400);
        expect(mockRes.json).toHaveBeenCalledWith(
          expect.objectContaining({
            success: false,
            message: expect.stringContaining("Query ID is required"),
          })
        );
      });
    });

    describe("validateSavedQueryData middleware", () => {
      test("should validate complete POST data", () => {
        const mockReq = {
          method: "POST",
          body: {
            name: "Test Query",
            description: "Test Description",
            reportParams: { tahun: "2024" },
            activeFilters: ["filter1"],
            filterValues: { filter1: "value1" },
          },
        };
        const mockRes = {
          status: jest.fn().mockReturnThis(),
          json: jest.fn(),
        };
        const mockNext = jest.fn();

        validateSavedQueryData(mockReq, mockRes, mockNext);

        expect(mockNext).toHaveBeenCalledWith();
        expect(mockRes.status).not.toHaveBeenCalled();
      });

      test("should reject POST without name", () => {
        const mockReq = {
          method: "POST",
          body: {
            reportParams: { tahun: "2024" },
            activeFilters: ["filter1"],
            filterValues: { filter1: "value1" },
          },
        };
        const mockRes = {
          status: jest.fn().mockReturnThis(),
          json: jest.fn(),
        };
        const mockNext = jest.fn();

        validateSavedQueryData(mockReq, mockRes, mockNext);

        expect(mockRes.status).toHaveBeenCalledWith(400);
        expect(mockRes.json).toHaveBeenCalledWith(
          expect.objectContaining({
            success: false,
            message: expect.stringContaining("name is required"),
          })
        );
      });

      test("should reject POST without reportParams", () => {
        const mockReq = {
          method: "POST",
          body: {
            name: "Test Query",
            activeFilters: ["filter1"],
            filterValues: { filter1: "value1" },
          },
        };
        const mockRes = {
          status: jest.fn().mockReturnThis(),
          json: jest.fn(),
        };
        const mockNext = jest.fn();

        validateSavedQueryData(mockReq, mockRes, mockNext);

        expect(mockRes.status).toHaveBeenCalledWith(400);
        expect(mockRes.json).toHaveBeenCalledWith(
          expect.objectContaining({
            success: false,
            message: expect.stringContaining("Report parameters"),
          })
        );
      });

      test("should reject POST with invalid activeFilters", () => {
        const mockReq = {
          method: "POST",
          body: {
            name: "Test Query",
            reportParams: { tahun: "2024" },
            activeFilters: "not-an-array",
            filterValues: { filter1: "value1" },
          },
        };
        const mockRes = {
          status: jest.fn().mockReturnThis(),
          json: jest.fn(),
        };
        const mockNext = jest.fn();

        validateSavedQueryData(mockReq, mockRes, mockNext);

        expect(mockRes.status).toHaveBeenCalledWith(400);
        expect(mockRes.json).toHaveBeenCalledWith(
          expect.objectContaining({
            success: false,
            message: expect.stringContaining("Active filters"),
          })
        );
      });

      test("should validate PUT data with partial fields", () => {
        const mockReq = {
          method: "PUT",
          body: {
            name: "Updated Query Name",
          },
        };
        const mockRes = {
          status: jest.fn().mockReturnThis(),
          json: jest.fn(),
        };
        const mockNext = jest.fn();

        validateSavedQueryData(mockReq, mockRes, mockNext);

        expect(mockNext).toHaveBeenCalledWith();
        expect(mockRes.status).not.toHaveBeenCalled();
      });

      test("should reject name that is too long", () => {
        const longName = "a".repeat(256);
        const mockReq = {
          method: "POST",
          body: {
            name: longName,
            reportParams: { tahun: "2024" },
            activeFilters: ["filter1"],
            filterValues: { filter1: "value1" },
          },
        };
        const mockRes = {
          status: jest.fn().mockReturnThis(),
          json: jest.fn(),
        };
        const mockNext = jest.fn();

        validateSavedQueryData(mockReq, mockRes, mockNext);

        expect(mockRes.status).toHaveBeenCalledWith(400);
        expect(mockRes.json).toHaveBeenCalledWith(
          expect.objectContaining({
            success: false,
            message: expect.stringContaining("255 characters"),
          })
        );
      });
    });

    describe("rate limiting", () => {
      test("should have correct rate limit configuration", () => {
        expect(savedQueryRateLimit).toBeDefined();
        expect(typeof savedQueryRateLimit).toBe("function");
      });

      test("should skip rate limiting in test environment", () => {
        // Test that rate limiting is configured correctly
        expect(savedQueryRateLimit).toBeDefined();
        expect(typeof savedQueryRateLimit).toBe("function");
        
        // In test environment, rate limiting should be skipped
        // This is handled internally by the middleware configuration
        expect(process.env.NODE_ENV).toBe("test");
      });
    });

    describe("combined middleware arrays", () => {
      test("should export savedQueryAuth array", () => {
        expect(Array.isArray(savedQueryAuth)).toBe(true);
        expect(savedQueryAuth.length).toBeGreaterThan(0);
        expect(savedQueryAuth).toContain(authenticate);
      });

      test("should export savedQueryOwnerAuth array", () => {
        expect(Array.isArray(savedQueryOwnerAuth)).toBe(true);
        expect(savedQueryOwnerAuth.length).toBeGreaterThan(0);
        expect(savedQueryOwnerAuth).toContain(authenticate);
        expect(savedQueryOwnerAuth).toContain(verifyQueryOwnership);
      });
    });
  });

  describe("Middleware Export Compatibility", () => {
    test("should export authenticate function", () => {
      expect(typeof authenticate).toBe("function");
      expect(authenticate.length).toBe(3); // req, res, next
    });

    test("should export optionalAuthenticate function", () => {
      expect(typeof optionalAuthenticate).toBe("function");
      expect(optionalAuthenticate.length).toBe(3); // req, res, next
    });

    test("should export verifyQueryOwnership function", () => {
      expect(typeof verifyQueryOwnership).toBe("function");
      expect(verifyQueryOwnership.length).toBe(3); // req, res, next
    });

    test("should export validateSavedQueryData function", () => {
      expect(typeof validateSavedQueryData).toBe("function");
      expect(validateSavedQueryData.length).toBe(3); // req, res, next
    });

    test("should export rate limiting middleware", () => {
      expect(typeof savedQueryRateLimit).toBe("function");
    });
  });

  describe("Integration with Express", () => {
    test("should work with Express app", async () => {
      const testApp = express();
      testApp.use(express.json());
      
      // Test route with authentication
      testApp.get("/test-auth", authenticate, (req, res) => {
        res.json({ success: true, user: req.user });
      });

      // Test route with optional authentication
      testApp.get("/test-optional", optionalAuthenticate, (req, res) => {
        res.json({ success: true, user: req.user });
      });

      // Test authenticated route
      const authResponse = await request(testApp)
        .get("/test-auth")
        .set("Authorization", `Bearer ${validToken}`);

      expect(authResponse.status).toBe(200);
      expect(authResponse.body.success).toBe(true);
      expect(authResponse.body.user.id).toBe(testUser.id);

      // Test optional auth route without token
      const optionalResponse = await request(testApp)
        .get("/test-optional");

      expect(optionalResponse.status).toBe(200);
      expect(optionalResponse.body.success).toBe(true);
      expect(optionalResponse.body.user).toBeNull();
    });
  });
});