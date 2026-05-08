import sequelizeMonev from "../src/config/sequelizeMonev.js";

async function checkTKD2026() {
  try {
    const res = await sequelizeMonev.query(`
      SELECT kddept, LEFT(kdakun, 2) as jenbel, SUM(pagu_dipa) as sum_dipa
      FROM monev2026.pagu_real_detail_harian_dipa_apbn_2026
      WHERE kddept = '999' AND LEFT(kdakun, 2) NOT LIKE '5%'
      GROUP BY kddept, LEFT(kdakun, 2)
    `);
    console.log("TKD Pagu 2026:", JSON.stringify(res[0], null, 2));
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

checkTKD2026();
