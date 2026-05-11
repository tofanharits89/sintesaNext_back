import sequelizeMonev from "../src/config/sequelizeMonev.js";
import { QueryTypes } from "sequelize";

async function test() {
  try {
    const results = await sequelizeMonev.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'data_bgn_2025'`,
      { type: QueryTypes.SELECT }
    );
    console.log(`All Tables Raw:`, JSON.stringify(results));
  } catch (err) {
    console.error(`Error testing:`, err.message);
  }
  process.exit(0);
}

test();
