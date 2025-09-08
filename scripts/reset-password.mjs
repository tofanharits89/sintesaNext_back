#!/usr/bin/env node

// Reset a user's password safely (hashing + unlock)
// Usage examples:
//   node scripts/reset-password.mjs --username superadmin --password "Admin123!2024"
//   RESET_USERNAME=superadmin RESET_PASSWORD="Admin123!2024" node scripts/reset-password.mjs

import { join, dirname } from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";

// Load environment variables from project .env (same as other scripts)
dotenv.config({ path: join(dirname(fileURLToPath(import.meta.url)), "../.env") });

import { testConnection } from "../src/config/sequelize.js";
import { User } from "../src/models/index.js";
import { hashPassword } from "../src/utils/password.js";

function parseArgs() {
  const args = process.argv.slice(2);
  const out = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--username" || a === "-u") out.username = args[++i];
    else if (a === "--password" || a === "-p") out.password = args[++i];
    else if (a === "--help" || a === "-h") out.help = true;
  }
  // Environment fallbacks
  out.username = out.username || process.env.RESET_USERNAME || "superadmin";
  out.password = out.password || process.env.RESET_PASSWORD;
  return out;
}

async function main() {
  const { username, password, help } = parseArgs();

  if (help || !password) {
    console.log("\nReset a user's password (hash + unlock)");
    console.log("Usage:");
    console.log("  node scripts/reset-password.mjs --username <name> --password <newPassword>");
    console.log(
      "  RESET_USERNAME=<name> RESET_PASSWORD=<newPassword> node scripts/reset-password.mjs",
    );
    console.log("\nDefaults: --username superadmin");
    process.exit(help ? 0 : 1);
  }

  try {
    console.log("🔌 Testing database connection...");
    const ok = await testConnection();
    if (!ok) {
      console.error("❌ Database connection failed");
      process.exit(1);
    }

    console.log(`🔎 Looking up user: ${username}`);
    const user = await User.findOne({ where: { username } });
    if (!user) {
      console.error(`❌ User not found: ${username}`);
      process.exit(1);
    }

    // Warn if password is weak (policy is enforced in create path, but we give a hint)
    if (password.length < 12) {
      console.warn("⚠️  Password is less than 12 characters. Consider a stronger password.");
    }

    console.log("🔐 Hashing new password...");
    const hashed = await hashPassword(password);

    user.password = hashed;
    user.login_attempts = 0;
    user.locked_until = null;
    await user.save();

    console.log("✅ Password reset succeeded");
    console.log(`   Username: ${username}`);
    console.log("   Account unlocked: yes");
    process.exit(0);
  } catch (err) {
    console.error("❌ Error:", err?.message || err);
    process.exit(1);
  }
}

main();
