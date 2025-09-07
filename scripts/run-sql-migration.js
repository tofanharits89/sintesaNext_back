// Usage:
//   PowerShell:
//     node backendNEx/scripts/run-sql-migration.js backendNEx/migrations/011-update-message-indexes.sql
//
// This script executes a .sql migration file against your MySQL/MariaDB database using mysql2 with multiple statements enabled.
// It reads DB connection settings from environment variables.
//
// Required env variables (examples):
//   DB_HOST=localhost
//   DB_PORT=3306
//   DB_USER=root
//   DB_PASSWORD=yourpassword
//   DB_NAME=your_database
//
// Optional: DATABASE_URL=mysql://user:pass@host:3306/dbname (used if present; DB_* take precedence)

import fs from "fs";
import path from "path";
import url from "url";
import dotenv from "dotenv";
import mysql from "mysql2/promise";

dotenv.config();

const __filename = url.fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function main() {
  const fileArg = process.argv[2];
  if (!fileArg) {
    console.error("Error: missing path to .sql file as first argument");
    console.error(
      "Example: node backendNEx/scripts/run-sql-migration.js backendNEx/migrations/011-update-message-indexes.sql"
    );
    process.exit(1);
  }

  const filePath = path.resolve(process.cwd(), fileArg);
  if (!fs.existsSync(filePath)) {
    console.error(`Error: file not found: ${filePath}`);
    process.exit(1);
  }

  const sql = fs.readFileSync(filePath, "utf8");

  // Prefer discrete DB_* envs; fallback to DATABASE_URL if provided
  const { DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME, DATABASE_URL } =
    process.env;

  let connectionConfig;

  if (DB_HOST && DB_USER && DB_NAME) {
    connectionConfig = {
      host: DB_HOST,
      port: DB_PORT ? Number(DB_PORT) : 3306,
      user: DB_USER,
      password: DB_PASSWORD || "",
      database: DB_NAME,
      multipleStatements: true, // required to run this migration in one call
      dateStrings: true,
    };
  } else if (DATABASE_URL) {
    // Minimal URL parse; mysql2 can accept a URL string directly
    connectionConfig = {
      uri: DATABASE_URL,
      multipleStatements: true,
      dateStrings: true,
    };
  } else {
    console.error(
      "Error: database connection details not found in environment variables."
    );
    console.error(
      "Provide DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME or DATABASE_URL."
    );
    process.exit(1);
  }

  let conn;
  const startedAt = Date.now();
  console.log(`Running migration file: ${filePath}`);
  try {
    conn = connectionConfig.uri
      ? await mysql.createConnection({
          uri: connectionConfig.uri,
          multipleStatements: true,
          dateStrings: true,
        })
      : await mysql.createConnection(connectionConfig);

    // Wrap execution in a transaction for safety
    await conn.beginTransaction();
    console.log("Executing SQL...");
    await conn.query(sql);
    await conn.commit();
    const ms = Date.now() - startedAt;
    console.log(`Migration executed successfully in ${ms} ms`);
    process.exit(0);
  } catch (err) {
    if (conn) {
      try {
        await conn.rollback();
      } catch (_) {}
    }
    console.error("Migration failed:", err.message);
    // Optionally print a slice of the SQL where error happened
    console.error(
      "Tip: Ensure the database user has privileges to drop/create indexes and that you target the correct schema (DB_NAME)."
    );
    process.exit(2);
  } finally {
    if (conn) {
      try {
        await conn.end();
      } catch (_) {}
    }
  }
}

main().catch((e) => {
  console.error("Unexpected failure:", e);
  process.exit(3);
});
