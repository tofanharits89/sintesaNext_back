import sequelizeMonev from "../src/config/sequelizeMonev.js";

async function searchTables() {
  try {
    const results = await sequelizeMonev.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'monev2025' 
        AND table_name LIKE '%dipa_apbn%'
    `);
    console.log(JSON.stringify(results[0], null, 2));
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

searchTables();
