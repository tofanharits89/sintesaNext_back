import sequelize from "../src/config/sequelize.js";

async function columnExists(table, column) {
  const [rows] = await sequelize.query(
    `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.COLUMNS 
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table AND COLUMN_NAME = :column`,
    { replacements: { table, column } },
  );
  return rows[0]?.cnt > 0;
}

async function indexExists(table, indexName) {
  const [rows] = await sequelize.query(
    `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.STATISTICS 
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table AND INDEX_NAME = :indexName`,
    { replacements: { table, indexName } },
  );
  return rows[0]?.cnt > 0;
}

async function addColumnIfMissing(table, column, ddl) {
  const exists = await columnExists(table, column);
  if (!exists) {
    console.log(`Adding column ${column} to ${table} ...`);
    await sequelize.query(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
    console.log(`Added column ${column}`);
  } else {
    console.log(`Column ${column} already exists`);
  }
}

async function createIndexIfMissing(table, indexName, column) {
  const exists = await indexExists(table, indexName);
  if (!exists) {
    console.log(`Creating index ${indexName} on ${table}(${column}) ...`);
    await sequelize.query(`CREATE INDEX ${indexName} ON ${table} (${column})`);
    console.log(`Created index ${indexName}`);
  } else {
    console.log(`Index ${indexName} already exists`);
  }
}

async function backfillHashes() {
  console.log("Backfilling token hashes ...");
  // token_hash
  await sequelize.query(
    `UPDATE sessions 
       SET token_hash = SHA2(token, 256)
     WHERE token IS NOT NULL AND (token_hash IS NULL OR token_hash = '')`,
  );
  // refresh_token_hash
  await sequelize.query(
    `UPDATE sessions 
       SET refresh_token_hash = SHA2(refresh_token, 256)
     WHERE refresh_token IS NOT NULL AND (refresh_token_hash IS NULL OR refresh_token_hash = '')`,
  );
  console.log("Backfill complete");
}

async function main() {
  try {
    console.log("Starting token hashing migration...");
    await sequelize.authenticate();
    console.log("DB connection OK");

    // 1) Add columns
    await addColumnIfMissing(
      "sessions",
      "token_hash",
      "token_hash CHAR(64) NULL AFTER refresh_token",
    );
    await addColumnIfMissing(
      "sessions",
      "refresh_token_hash",
      "refresh_token_hash CHAR(64) NULL AFTER token_hash",
    );

    // 2) Backfill
    await backfillHashes();

    // 3) Indexes
    await createIndexIfMissing("sessions", "idx_sessions_token_hash", "token_hash");
    await createIndexIfMissing("sessions", "idx_sessions_refresh_token_hash", "refresh_token_hash");

    console.log("Migration completed successfully.");
    process.exit(0);
  } catch (err) {
    console.error("Migration failed:", err.message);
    process.exit(1);
  } finally {
    try {
      await sequelize.close();
    } catch {}
  }
}

main();
