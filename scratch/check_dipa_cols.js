import sequelizeMonev from "../src/config/sequelizeMonev.js";

async function checkCols() {
  try {
    const res = await sequelizeMonev.query(`
      SELECT column_name FROM information_schema.columns 
      WHERE table_schema = 'monev2025' AND table_name = 'pagu_real_detail_harian_dipa_apbn_2025'
      AND column_name LIKE 'pagu%'
    `);
    console.log(JSON.stringify(res[0], null, 2));
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

checkCols();
