import { Sequelize } from "sequelize";
import { config } from "./src/config/index.js";

const dbName = "v3_next";
const sequelize = new Sequelize(dbName, config.database.username!, config.database.password!, {
  host: config.database.host,
  port: config.database.port,
  dialect: "postgres",
  logging: false,
});

async function testConnection() {
  try {
    await sequelize.authenticate();
    console.log(`Connection to ${dbName} has been established successfully.`);

    // List tables in public schema
    const tables = await sequelize.query(
      `SELECT table_name FROM information_schema.tables 
       WHERE table_schema = 'public' 
       ORDER BY table_name;`,
    );
    console.log("Tables in public schema:", JSON.stringify(tables[0], null, 2));
  } catch (error) {
    console.error(`Unable to connect to the database ${dbName}:`, error);
  } finally {
    await sequelize.close();
  }
}

testConnection();
