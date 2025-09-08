import sequelize from "../src/config/sequelize.js";

async function dropColumnIfExists(queryInterface, table, column) {
  const desc = await queryInterface.describeTable(table);
  if (desc[column]) {
    console.log(`- Dropping column ${table}.${column} ...`);
    await queryInterface.removeColumn(table, column);
    console.log(`  ✓ Dropped ${table}.${column}`);
  } else {
    console.log(`- Skipping ${table}.${column} (not present)`);
  }
}

async function main() {
  const qi = sequelize.getQueryInterface();
  const dialect = sequelize.getDialect();
  console.log(`Dialect: ${dialect}`);

  if (dialect === "sqlite") {
    console.log("SQLite detected. Skipping DROP COLUMN migration (not supported in-memory).");
    process.exit(0);
  }

  try {
    await sequelize.authenticate();
    console.log("Connected to database.");

    await dropColumnIfExists(qi, "sessions", "token");
    await dropColumnIfExists(qi, "sessions", "refresh_token");

    console.log("Done.");
    process.exit(0);
  } catch (err) {
    console.error("Migration failed:", err);
    process.exit(1);
  } finally {
    try {
      await sequelize.close();
    } catch {}
  }
}

main();
