// Global test setup
import { jest } from "@jest/globals";
// Expose jest on global for tests that assume a CommonJS global 'jest'
// This ensures files that use `jest.mock()` without importing from @jest/globals work.
if (!global.jest) {
  // eslint-disable-next-line no-undef
  global.jest = jest;
}
import fs from "fs";
import path from "path";
import jwt from "jsonwebtoken";

// Set test environment variables
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-access-secret";
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || "test-refresh-secret";
process.env.JWT_ISSUER = process.env.JWT_ISSUER || "sintesa-backend";
process.env.JWT_AUDIENCE = process.env.JWT_AUDIENCE || "sintesa-frontend";
process.env.API_PREFIX = process.env.API_PREFIX || "/api/v1";

// Ensure logs directory exists to avoid winston file transport errors in tests
try {
  const logsDir = path.join(process.cwd(), "logs");
  if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir, { recursive: true });
} catch {}

// Lazily import sequelize and models to avoid circulars if tests mock modules
let initialized = false;
async function initDbOnce() {
  if (initialized) return;
  initialized = true;
  const { default: sequelize, syncDatabase } = await import("../src/config/sequelize.js");
  await syncDatabase(true);
  const { User } = await import("../src/models/index.js");

  // Seed deterministic test users referenced by tests
  const seedUsers = [
    {
      id: "39469013-df11-4d72-9f9c-6caa89fb70e5",
      username: "user",
      name: "Test User",
      email: "user@example.com",
      password: "Aa!234567890",
      role: "lainnya",
      status: "active",
    },
    {
      id: "51bf1410-d592-4ec0-b5a5-ce1bbb6e20ab",
      username: "coadmin",
      name: "Co Admin",
      email: "coadmin@example.com",
      password: "Aa!234567890",
      role: "co_admin",
      status: "active",
    },
  ];

  for (const u of seedUsers) {
    const existing = await User.findByPk(u.id);
    if (!existing) await User.create(u);
  }
}

// Increase timeout for database operations
jest.setTimeout(30000);

// Initialize DB and seed before each test file runs
beforeAll(async () => {
  await initDbOnce();
});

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
    password: "Aa!234567890",
    role: "lainnya",
    status: "active",
    ...overrides,
  }),

  // Issue a signed JWT for tests
  issueToken: (payload = {}) =>
    jwt.sign(
      { aud: process.env.JWT_AUDIENCE, iss: process.env.JWT_ISSUER, ...payload },
      process.env.JWT_SECRET,
      { expiresIn: "1h" },
    ),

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

// Surface uncaught exceptions (e.g., thrown during module load)
process.on("uncaughtException", (err) => {
  console.error("Uncaught Exception:", err);
});

// Cleanup function for tests
afterEach(() => {
  // Clear all timers
  jest.clearAllTimers();

  // Clear all mocks
  jest.clearAllMocks();
});

export default {};
