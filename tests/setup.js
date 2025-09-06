// Global test setup
import { jest } from "@jest/globals";

// Set test environment variables
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-access-secret";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret";
process.env.JWT_ISSUER = "sintesa-backend-test";
process.env.JWT_AUDIENCE = "sintesa-frontend-test";
process.env.API_PREFIX = "/api/v1";

// Increase timeout for database operations
jest.setTimeout(30000);

// Global test utilities
global.testUtils = {
  // Helper to create test query data
  createTestQueryData: (overrides = {}) => ({
    name: `Test Query ${Date.now()}`,
    description: "Test query description",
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
    ...overrides,
  }),

  // Helper to create test user data
  createTestUserData: (overrides = {}) => ({
    username: `testuser_${Date.now()}`,
    name: "Test User",
    email: `test_${Date.now()}@example.com`,
    password: "hashedpassword",
    role: "user",
    ...overrides,
  }),

  // Helper to wait for async operations
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),

  // Helper to generate unique names
  uniqueName: (prefix = "test") =>
    `${prefix}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
};

// Mock console methods in test environment to reduce noise
if (process.env.NODE_ENV === "test") {
  global.console = {
    ...console,
    // Keep error and warn for debugging
    log: jest.fn(),
    debug: jest.fn(),
    info: jest.fn(),
  };
}

// Global error handler for unhandled promises
process.on("unhandledRejection", (reason, promise) => {
  console.error("Unhandled Rejection at:", promise, "reason:", reason);
});

// Cleanup function for tests
global.afterEach(() => {
  // Clear all timers
  jest.clearAllTimers();

  // Clear all mocks
  jest.clearAllMocks();
});

export default {};
