import sequelizeMonev from "../src/config/sequelizeMonev.js";

async function checkKL() {
  try {
    const res = await sequelizeMonev.query(`
      SELECT kddept, kdunit, SUM(pagu_apbn) as sum_apbn, SUM(pagu_dipa) as sum_dipa
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025
      WHERE kddept != '999'
      GROUP BY kddept, kdunit
      LIMIT 10
    `);
    console.log("K/L Pagu comparison 2025:", JSON.stringify(res[0], null, 2));
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

checkKL();
