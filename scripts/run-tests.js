#!/usr/bin/env node

import { spawn } from "child_process";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const projectRoot = join(__dirname, "..");

// Test configurations
const testConfigs = {
  unit: {
    pattern: "savedQuery*.test.js",
    description: "Unit Tests",
    timeout: 10000,
  },
  integration: {
    pattern: "savedQueryIntegration.test.js",
    description: "Integration Tests",
    timeout: 30000,
  },
  e2e: {
    pattern: "savedQueryE2E.test.js",
    description: "End-to-End Tests",
    timeout: 60000,
  },
  all: {
    pattern: "savedQuery*.test.js",
    description: "All Saved Query Tests",
    timeout: 60000,
  },
};

function runTests(testType = "all", options = {}) {
  return new Promise((resolve, reject) => {
    const config = testConfigs[testType] || testConfigs.all;

    const jestArgs = [
      "--testPathPattern",
      config.pattern,
      "--testTimeout",
      config.timeout.toString(),
      "--verbose",
    ];

    // Add coverage if requested
    if (options.coverage) {
      jestArgs.push("--coverage");
    }

    // Add watch mode if requested
    if (options.watch) {
      jestArgs.push("--watch");
    }

    // Add specific test file if provided
    if (options.testFile) {
      jestArgs.push("--testNamePattern", options.testFile);
    }

    // Run in band for integration tests to avoid database conflicts
    if (testType === "integration" || testType === "e2e") {
      jestArgs.push("--runInBand");
    }

    console.log(`\n🧪 Running ${config.description}...`);
    console.log(`Command: npx jest ${jestArgs.join(" ")}\n`);

    const jest = spawn("npx", ["jest", ...jestArgs], {
      cwd: projectRoot,
      stdio: "inherit",
      env: {
        ...process.env,
        NODE_ENV: "test",
      },
    });

    jest.on("close", (code) => {
      if (code === 0) {
        console.log(`\n✅ ${config.description} completed successfully!`);
        resolve(code);
      } else {
        console.log(`\n❌ ${config.description} failed with exit code ${code}`);
        reject(new Error(`Tests failed with exit code ${code}`));
      }
    });

    jest.on("error", (error) => {
      console.error(`\n💥 Error running ${config.description}:`, error);
      reject(error);
    });
  });
}

async function main() {
  const args = process.argv.slice(2);
  const testType = args[0] || "all";

  const options = {
    coverage: args.includes("--coverage"),
    watch: args.includes("--watch"),
    testFile: args.find((arg) => arg.startsWith("--testNamePattern="))?.split("=")[1],
  };

  try {
    console.log("🚀 Starting Saved Query System Tests...");
    console.log(`📊 Test Type: ${testType}`);
    console.log(`📈 Coverage: ${options.coverage ? "enabled" : "disabled"}`);
    console.log(`👀 Watch Mode: ${options.watch ? "enabled" : "disabled"}`);

    if (options.testFile) {
      console.log(`🎯 Specific Test: ${options.testFile}`);
    }

    await runTests(testType, options);

    console.log("\n🎉 All tests completed successfully!");
    process.exit(0);
  } catch (error) {
    console.error("\n💥 Test execution failed:", error.message);
    process.exit(1);
  }
}

// Handle CLI usage
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(console.error);
}

export { runTests };
