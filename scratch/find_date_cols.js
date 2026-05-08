import sequelizeMonev from "../src/config/sequelizeMonev.js";

async function findDateColumns() {
  try {
    const results = await sequelizeMonev.query(`
      SELECT table_name, column_name, data_type 
      FROM information_schema.columns 
      WHERE table_schema = 'monev2025' 
        AND table_name IN ('pagu_real_detail_harian_2025', 'pagu_real_detail_harian_apbn_2025')
        AND (data_type LIKE '%date%' OR data_type LIKE '%timestamp%' OR column_name LIKE 'tg%')
    `);
    console.log(JSON.stringify(results[0], null, 2));
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

findDateColumns();
