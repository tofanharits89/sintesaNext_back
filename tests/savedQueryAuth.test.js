import { jest } from "@jest/globals";
import { validateSavedQueryData } from "../src/middleware/savedQueryAuth.js";

describe("SavedQuery Authentication Middleware", () => {
  let req, res, next;

  beforeEach(() => {
    // Setup mock request, response, and next
    req = {
      params: {},
      body: {},
      user: {
        id: "user-123",
        role: "user",
      },
    };

    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };

    next = jest.fn();
  });

  describe("validateSavedQueryData", () => {
    test("should validate required fields for POST request", () => {
      req.method = "POST";
      req.body = {
        name: "Test Query",
        description: "Test description",
        reportParams: { tahun: "2024" },
        activeFilters: ["filter1"],
        filterValues: { filter1: "value1" },
      };

      validateSavedQueryData(req, res, next);

      expect(next).toHaveBeenCalled();
      expect(res.status).not.toHaveBeenCalled();
    });

    test("should reject POST request with missing name", () => {
      req.method = "POST";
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

    test("should reject POST request with empty name", () => {
      req.method = "POST";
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

    test("should reject POST request with missing reportParams", () => {
      req.method = "POST";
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

    test("should reject POST request with invalid activeFilters", () => {
      req.method = "POST";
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

    test("should reject POST request with invalid filterValues", () => {
      req.method = "POST";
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

    test("should validate optional fields for PUT request", () => {
      req.method = "PUT";
      req.body = {
        name: "Updated Query",
        description: "Updated description",
      };

      validateSavedQueryData(req, res, next);

      expect(next).toHaveBeenCalled();
      expect(res.status).not.toHaveBeenCalled();
    });

    test("should reject PUT request with invalid name", () => {
      req.method = "PUT";
      req.body = {
        name: "",
      };

      validateSavedQueryData(req, res, next);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Query name must be a non-empty string",
      });
    });

    test("should reject request with name too long", () => {
      req.method = "POST";
      req.body = {
        name: "a".repeat(256), // 256 characters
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

    test("should reject request with description too long", () => {
      req.method = "POST";
      req.body = {
        name: "Test Query",
        description: "a".repeat(1001), // 1001 characters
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
  });
});
