import { jest } from "@jest/globals";
// ESM-friendly mocking and dynamic import of the module under test will be set up below

// Mock the SavedQuery model
const mockSavedQuery = {
  findOne: jest.fn(),
};

let validateSavedQueryData, verifyQueryOwnership;

describe("SavedQuery Middleware", () => {
  let req, res, next;

  beforeEach(() => {
    req = {
      method: "POST",
      params: {},
      body: {},
      user: { id: "user-123", role: "user" },
    };

    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };

    next = jest.fn();

    // Clear all mocks
    jest.clearAllMocks();
    mockSavedQuery.findOne.mockClear();
  });

  describe("validateSavedQueryData", () => {
    beforeAll(async () => {
      ({ validateSavedQueryData } = await import("../src/middleware/savedQueryAuth.js"));
    });
    describe("POST request validation", () => {
      beforeEach(() => {
        req.method = "POST";
      });

      test("should pass validation with complete valid data", () => {
        req.body = {
          name: "Test Query",
          description: "Test description",
          reportParams: {
            tahun: "2024",
            tipeLaporan: "bulanan",
            pembulatan: "ribuan",
          },
          activeFilters: ["filter1", "filter2"],
          filterValues: {
            filter1: "value1",
            filter2: "value2",
          },
        };

        validateSavedQueryData(req, res, next);

        expect(next).toHaveBeenCalled();
        expect(res.status).not.toHaveBeenCalled();
        expect(res.json).not.toHaveBeenCalled();
      });

      test("should pass validation without optional description", () => {
        req.body = {
          name: "Test Query",
          reportParams: { tahun: "2024" },
          activeFilters: ["filter1"],
          filterValues: { filter1: "value1" },
        };

        validateSavedQueryData(req, res, next);

        expect(next).toHaveBeenCalled();
        expect(res.status).not.toHaveBeenCalled();
      });

      test("should reject missing name", () => {
        req.body = {
          reportParams: { tahun: "2024" },
          activeFilters: ["filter1"],
          filterValues: { filter1: "value1" },
        };

        validateSavedQueryData(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
          success: false,
          message: "Query name is required and must be a non-empty string",
        });
        expect(next).not.toHaveBeenCalled();
      });

      test("should reject empty name", () => {
        req.body = {
          name: "   ",
          reportParams: { tahun: "2024" },
          activeFilters: ["filter1"],
          filterValues: { filter1: "value1" },
        };

        validateSavedQueryData(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
          success: false,
          message: "Query name is required and must be a non-empty string",
        });
      });

      test("should reject non-string name", () => {
        req.body = {
          name: 123,
          reportParams: { tahun: "2024" },
          activeFilters: ["filter1"],
          filterValues: { filter1: "value1" },
        };

        validateSavedQueryData(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
          success: false,
          message: "Query name is required and must be a non-empty string",
        });
      });

      test("should reject name that is too long", () => {
        req.body = {
          name: "a".repeat(256),
          reportParams: { tahun: "2024" },
          activeFilters: ["filter1"],
          filterValues: { filter1: "value1" },
        };

        validateSavedQueryData(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
          success: false,
          message: "Query name must be less than 255 characters",
        });
      });

      test("should reject description that is too long", () => {
        req.body = {
          name: "Test Query",
          description: "a".repeat(1001),
          reportParams: { tahun: "2024" },
          activeFilters: ["filter1"],
          filterValues: { filter1: "value1" },
        };

        validateSavedQueryData(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
          success: false,
          message: "Description must be less than 1000 characters",
        });
      });

      test("should reject missing reportParams", () => {
        req.body = {
          name: "Test Query",
          activeFilters: ["filter1"],
          filterValues: { filter1: "value1" },
        };

        validateSavedQueryData(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
          success: false,
          message: "Report parameters are required and must be an object",
        });
      });

      test("should reject non-object reportParams", () => {
        req.body = {
          name: "Test Query",
          reportParams: "not-an-object",
          activeFilters: ["filter1"],
          filterValues: { filter1: "value1" },
        };

        validateSavedQueryData(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
          success: false,
          message: "Report parameters are required and must be an object",
        });
      });

      test("should reject missing activeFilters", () => {
        req.body = {
          name: "Test Query",
          reportParams: { tahun: "2024" },
          filterValues: { filter1: "value1" },
        };

        validateSavedQueryData(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
          success: false,
          message: "Active filters are required and must be an array",
        });
      });

      test("should reject non-array activeFilters", () => {
        req.body = {
          name: "Test Query",
          reportParams: { tahun: "2024" },
          activeFilters: "not-an-array",
          filterValues: { filter1: "value1" },
        };

        validateSavedQueryData(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
          success: false,
          message: "Active filters are required and must be an array",
        });
      });

      test("should reject missing filterValues", () => {
        req.body = {
          name: "Test Query",
          reportParams: { tahun: "2024" },
          activeFilters: ["filter1"],
        };

        validateSavedQueryData(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
          success: false,
          message: "Filter values are required and must be an object",
        });
      });

      test("should reject non-object filterValues", () => {
        req.body = {
          name: "Test Query",
          reportParams: { tahun: "2024" },
          activeFilters: ["filter1"],
          filterValues: ["not-an-object"],
        };

        validateSavedQueryData(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
          success: false,
          message: "Filter values are required and must be an object",
        });
      });

      test("should accept empty arrays and objects", () => {
        req.body = {
          name: "Test Query",
          reportParams: {},
          activeFilters: [],
          filterValues: {},
        };

        validateSavedQueryData(req, res, next);

        expect(next).toHaveBeenCalled();
        expect(res.status).not.toHaveBeenCalled();
      });
    });

    describe("PUT request validation", () => {
      beforeEach(() => {
        req.method = "PUT";
      });

      test("should pass validation with valid name only", () => {
        req.body = {
          name: "Updated Query Name",
        };

        validateSavedQueryData(req, res, next);

        expect(next).toHaveBeenCalled();
        expect(res.status).not.toHaveBeenCalled();
      });

      test("should pass validation with valid description only", () => {
        req.body = {
          description: "Updated description",
        };

        validateSavedQueryData(req, res, next);

        expect(next).toHaveBeenCalled();
        expect(res.status).not.toHaveBeenCalled();
      });

      test("should pass validation with both name and description", () => {
        req.body = {
          name: "Updated Query Name",
          description: "Updated description",
        };

        validateSavedQueryData(req, res, next);

        expect(next).toHaveBeenCalled();
        expect(res.status).not.toHaveBeenCalled();
      });

      test("should pass validation with empty body", () => {
        req.body = {};

        validateSavedQueryData(req, res, next);

        expect(next).toHaveBeenCalled();
        expect(res.status).not.toHaveBeenCalled();
      });

      test("should reject empty name", () => {
        req.body = {
          name: "   ",
        };

        validateSavedQueryData(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
          success: false,
          message: "Query name must be a non-empty string",
        });
      });

      test("should reject non-string name", () => {
        req.body = {
          name: 123,
        };

        validateSavedQueryData(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
          success: false,
          message: "Query name must be a non-empty string",
        });
      });

      test("should reject name that is too long", () => {
        req.body = {
          name: "a".repeat(256),
        };

        validateSavedQueryData(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
          success: false,
          message: "Query name must be less than 255 characters",
        });
      });

      test("should reject description that is too long", () => {
        req.body = {
          description: "a".repeat(1001),
        };

        validateSavedQueryData(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
          success: false,
          message: "Description must be less than 1000 characters",
        });
      });

      test("should ignore reportParams, activeFilters, and filterValues in PUT", () => {
        req.body = {
          name: "Updated Query",
          reportParams: { tahun: "2025" },
          activeFilters: ["newFilter"],
          filterValues: { newFilter: "newValue" },
        };

        validateSavedQueryData(req, res, next);

        expect(next).toHaveBeenCalled();
        expect(res.status).not.toHaveBeenCalled();
      });
    });

    describe("Other HTTP methods", () => {
      test("should pass validation for GET request", () => {
        req.method = "GET";
        req.body = {};

        validateSavedQueryData(req, res, next);

        expect(next).toHaveBeenCalled();
        expect(res.status).not.toHaveBeenCalled();
      });

      test("should pass validation for DELETE request", () => {
        req.method = "DELETE";
        req.body = {};

        validateSavedQueryData(req, res, next);

        expect(next).toHaveBeenCalled();
        expect(res.status).not.toHaveBeenCalled();
      });
    });
  });

  describe("verifyQueryOwnership", () => {
    beforeAll(async () => {
      await jest.resetModules();
      await jest.unstable_mockModule("../src/models/index.js", () => ({
        User: { findByPk: jest.fn() },
        Session: {},
        Conversation: {},
        Message: {},
        ConversationParticipant: {},
        Notification: {},
        NotificationRead: {},
        UserLoginHistory: {},
        MenuUsage: {},
        Carisatker: {},
        SavedQuery: mockSavedQuery,
        syncModels: jest.fn(),
        validateAssociations: jest.fn(),
      }));
      ({ verifyQueryOwnership } = await import("../src/middleware/savedQueryAuth.js"));
    });
    beforeEach(() => {
      req.params.id = "query-123";
      req.user.id = "user-123";
    });

    test("should pass when user owns the query", async () => {
      const mockQuery = {
        id: "query-123",
        name: "Test Query",
        user_id: "user-123",
      };

      mockSavedQuery.findOne.mockResolvedValue(mockQuery);

      await verifyQueryOwnership(req, res, next);

      expect(mockSavedQuery.findOne).toHaveBeenCalledWith({
        where: {
          id: "query-123",
          user_id: "user-123",
        },
      });
      expect(req.savedQuery).toBe(mockQuery);
      expect(next).toHaveBeenCalled();
      expect(res.status).not.toHaveBeenCalled();
    });

    test("should return 404 when query not found", async () => {
      mockSavedQuery.findOne.mockResolvedValue(null);

      await verifyQueryOwnership(req, res, next);

      expect(mockSavedQuery.findOne).toHaveBeenCalledWith({
        where: {
          id: "query-123",
          user_id: "user-123",
        },
      });
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Saved query not found or access denied",
        error: {
          code: "QUERY_NOT_FOUND",
        },
      });
      expect(next).not.toHaveBeenCalled();
    });

    test("should return 404 when user does not own the query", async () => {
      mockSavedQuery.findOne.mockResolvedValue(null);

      await verifyQueryOwnership(req, res, next);

      expect(mockSavedQuery.findOne).toHaveBeenCalledWith({
        where: {
          id: "query-123",
          user_id: "user-123",
        },
      });
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Saved query not found or access denied",
        error: {
          code: "QUERY_NOT_FOUND",
        },
      });
      expect(next).not.toHaveBeenCalled();
    });

    test("should handle database errors", async () => {
      const dbError = new Error("Database connection failed");
      mockSavedQuery.findOne.mockRejectedValue(dbError);

      await verifyQueryOwnership(req, res, next);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Failed to verify query ownership",
        error: {
          code: "DATABASE_ERROR",
        },
      });
      expect(next).not.toHaveBeenCalled();
    });

    test("should handle missing query ID", async () => {
      req.params.id = undefined;

      await verifyQueryOwnership(req, res, next);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Query ID is required",
        error: {
          code: "MISSING_QUERY_ID",
        },
      });
      expect(mockSavedQuery.findOne).not.toHaveBeenCalled();
      expect(next).not.toHaveBeenCalled();
    });

    test("should handle missing user", async () => {
      req.user = undefined;

      await verifyQueryOwnership(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Authentication required",
        error: {
          code: "AUTHENTICATION_REQUIRED",
        },
      });
      expect(mockSavedQuery.findOne).not.toHaveBeenCalled();
      expect(next).not.toHaveBeenCalled();
    });

    test("should handle invalid UUID format", async () => {
      req.params.id = "invalid-uuid";

      await verifyQueryOwnership(req, res, next);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Invalid query ID format",
        error: {
          code: "INVALID_QUERY_ID",
        },
      });
      expect(mockSavedQuery.findOne).not.toHaveBeenCalled();
      expect(next).not.toHaveBeenCalled();
    });
  });
});
