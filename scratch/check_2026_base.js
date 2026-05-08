import sequelizeMonev from "../src/config/sequelizeMonev.js";

async function check2026Base() {
  try {
    const res = await sequelizeMonev.query(`
      SELECT kddept, LEFT(kdakun, 2) as jenbel, SUM(pagu) as total_pagu
      FROM monev2026.pagu_real_detail_harian_2026
      WHERE kddept = '999'
      GROUP BY kddept, LEFT(kdakun, 2)
    `);
    console.log("BA 999 in harian_2026:", JSON.stringify(res[0], null, 2));
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

check2026Base();
