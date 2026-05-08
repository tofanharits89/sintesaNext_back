import sequelizeMonev from "../src/config/sequelizeMonev.js";

async function listColumns() {
  try {
    const results = await sequelizeMonev.query(`
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_schema = 'monev2025' 
        AND table_name = 'pagu_real_detail_harian_2025'
    `);
    console.log(JSON.stringify(results[0], null, 2));
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

listColumns();
