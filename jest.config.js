const coverageEnabled = process.env.COVERAGE === "true";

export default {
  testEnvironment: "node",
  transform: {
    "^.+\\.(t|j)sx?$": [
      "@swc/jest",
      {
        jsc: {
          parser: { syntax: "typescript", tsx: false },
          target: "ES2022",
        },
        module: { type: "commonjs" },
        sourceMaps: "inline",
      },
    ],
  },
  extensionsToTreatAsEsm: [".ts", ".tsx"],
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
    "^(\\.{1,2}/.*)\\.js$": "$1",
    "^isomorphic-dompurify$": "<rootDir>/tests/__mocks__/isomorphic-dompurify.js",
  },
  moduleFileExtensions: ["ts", "js", "json"],
  collectCoverage: coverageEnabled,
  collectCoverageFrom: [
    "src/**/*.{js,ts}",
    "!src/server.js",
    "!src/server.ts",
    "!src/config/**",
    "!src/**/*.test.{js,ts}",
    "!src/**/__tests__/**",
  ],
  coverageDirectory: "coverage",
  coverageReporters: ["text", "lcov", "html"],
  coverageThreshold: coverageEnabled
    ? {
        global: {
          branches: 80,
          functions: 80,
          lines: 80,
          statements: 80,
        },
        // Specific thresholds for saved query components
        "src/services/savedQueryService.js": {
          branches: 90,
          functions: 90,
          lines: 90,
          statements: 90,
        },
        "src/controllers/savedQueryController.js": {
          branches: 85,
          functions: 85,
          lines: 85,
          statements: 85,
        },
        "src/middleware/savedQueryAuth.js": {
          branches: 85,
          functions: 85,
          lines: 85,
          statements: 85,
        },
      }
    : undefined,
  testMatch: ["**/tests/**/*.test.js", "**/tests/**/*.test.ts", "**/__tests__/**/*.test.js", "**/__tests__/**/*.test.ts"],
  testPathIgnorePatterns: ["/node_modules/", "/coverage/", "/dist/"],
  transformIgnorePatterns: [
    "node_modules/(?!(node-fetch|fetch-blob|data-uri-to-buffer|formdata-polyfill|parse5|jsdom|isomorphic-dompurify)/)"
  ],
  setupFilesAfterEnv: ["<rootDir>/tests/setup.js"],
  testTimeout: 30000, // 30 seconds for integration tests
  verbose: true,
  forceExit: true,
  detectOpenHandles: true,
};
