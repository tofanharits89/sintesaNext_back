#!/usr/bin/env node

import mysql from "mysql2/promise";
import dotenv from "dotenv";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

dotenv.config({ path: join(__dirname, "../.env") });

async function ensureColumn(connection, table, column, definition) {
  const [rows] = await connection.execute(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [process.env.DB_NAME || "v3_next", table, column],
  );
  if (rows.length === 0) {
    console.log(`➕ Adding column ${column} to ${table}...`);
    await connection.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    console.log(`✅ Column ${column} added`);
  } else {
    console.log(`ℹ️ Column ${column} already exists`);
  }
}

async function ensureIndex(connection, table, indexName, columns, unique = false) {
  const [rows] = await connection.execute(
    `SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1`,
    [process.env.DB_NAME || "v3_next", table, indexName],
  );
  if (rows.length === 0) {
    console.log(
      `➕ Creating ${unique ? "UNIQUE " : ""}index ${indexName} on ${table}(${columns})...`,
    );
    await connection.execute(
      `CREATE ${unique ? "UNIQUE " : ""}INDEX ${indexName} ON ${table}(${columns})`,
    );
    console.log(`✅ Index ${indexName} created`);
  } else {
    console.log(`ℹ️ Index ${indexName} already exists`);
  }
}

async function dropIndexIfExists(connection, table, indexName) {
  const [rows] = await connection.execute(
    `SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1`,
    [process.env.DB_NAME || "v3_next", table, indexName],
  );
  if (rows.length > 0) {
    console.log(`🗑️ Dropping index ${indexName} on ${table}...`);
    await connection.execute(`ALTER TABLE ${table} DROP INDEX ${indexName}`);
    console.log(`✅ Index ${indexName} dropped`);
  } else {
    console.log(`ℹ️ Index ${indexName} does not exist`);
  }
}

async function run() {
  let connection;
  try {
    console.log("🚀 Running scoped saved_queries migration (005)...");
    connection = await mysql.createConnection({
      host: process.env.DB_HOST || "localhost",
      port: parseInt(process.env.DB_PORT || "3399", 10),
      user: process.env.DB_USER || "root",
      password: process.env.DB_PASSWORD || "pdpsipa2025",
      database: process.env.DB_NAME || "v3_next",
      multipleStatements: true,
    });
    console.log("✅ Connected to DB");

    await connection.beginTransaction();

    // 1) Ensure scope column exists
    await ensureColumn(
      connection,
      "saved_queries",
      "scope",
      "VARCHAR(32) NOT NULL DEFAULT 'general'",
    );

    // 2) Ensure non-unique scope index exists
    await ensureIndex(connection, "saved_queries", "idx_saved_queries_scope", "scope");

    // 3) Replace unique index (user_id, name) with (user_id, scope, name)
    await dropIndexIfExists(connection, "saved_queries", "unique_user_query_name");
    await ensureIndex(
      connection,
      "saved_queries",
      "unique_user_scope_query_name",
      "user_id, scope, name",
      true,
    );

    await connection.commit();
    console.log("🎉 Migration 005 finished successfully.");
  } catch (err) {
    if (connection) {
      await connection.rollback();
    }
    console.error("❌ Migration 005 failed:", err.message);
    console.error(err.stack);
    process.exitCode = 1;
  } finally {
    if (connection) {
      await connection.end();
      console.log("🔌 DB connection closed");
    }
  }
}

run();
