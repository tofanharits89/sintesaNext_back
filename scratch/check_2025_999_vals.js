import sequelizeMonev from "../src/config/sequelizeMonev.js";

async function check2025_999() {
  try {
    const res = await sequelizeMonev.query(`
      SELECT kddept, LEFT(kdakun, 2) as jenbel, SUM(pagu_apbn) as total_apbn, SUM(pagu_dipa) as total_dipa
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025
      WHERE kddept = '999'
      GROUP BY kddept, LEFT(kdakun, 2)
    `);
    console.log("BA 999 in dipa_apbn_2025:", JSON.stringify(res[0], null, 2));
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

check2025_999();
