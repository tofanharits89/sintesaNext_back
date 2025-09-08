#!/usr/bin/env node

import mysql from "mysql2/promise";
import dotenv from "dotenv";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

// Load env
dotenv.config({ path: join(dirname(fileURLToPath(import.meta.url)), "../.env") });

async function run() {
  let conn;
  try {
    console.log("🔧 Ensuring menu_usage table exists...");
    conn = await mysql.createConnection({
      host: process.env.DB_HOST || "localhost",
      port: parseInt(process.env.DB_PORT) || 3399,
      user: process.env.DB_USER || "root",
      password: process.env.DB_PASSWORD || "pdpsipa2025",
      database: process.env.DB_NAME || "v3_next",
      multipleStatements: true,
    });

    await conn.execute(`
      CREATE TABLE IF NOT EXISTS menu_usage (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL,
        menu VARCHAR(100) NOT NULL,
        submenu VARCHAR(150) NULL,
        path VARCHAR(255) NULL,
        ip_address VARCHAR(45) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_menu (menu),
        INDEX idx_submenu (submenu),
        INDEX idx_created_at (created_at),
        INDEX idx_user_created (user_id, created_at),
        CONSTRAINT fk_menu_usage_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    console.log("✅ menu_usage table ready");
    process.exit(0);
  } catch (e) {
    console.error("❌ Failed:", e.message);
    process.exit(1);
  } finally {
    if (conn) await conn.end().catch(() => {});
  }
}

run();
