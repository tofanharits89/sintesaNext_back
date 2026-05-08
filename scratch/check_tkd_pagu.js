import sequelizeMonev from "../src/config/sequelizeMonev.js";

async function checkTKD() {
  try {
    const res = await sequelizeMonev.query(`
      SELECT kddept, LEFT(kdakun, 2) as jenbel, SUM(pagu_dipa) as sum_dipa
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025
      WHERE kddept = '999' AND LEFT(kdakun, 2) NOT LIKE '5%'
      GROUP BY kddept, LEFT(kdakun, 2)
    `);
    console.log("TKD Pagu 2025:", JSON.stringify(res[0], null, 2));
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

checkTKD();
