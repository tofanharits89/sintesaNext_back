import sequelizeMonev from "../src/config/sequelizeMonev.js";

async function checkTKDDepts() {
  try {
    const res = await sequelizeMonev.query(`
      SELECT kddept, COUNT(*) 
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025 
      WHERE LEFT(kdakun, 2) IN ('61', '62', '63', '64', '65', '66', '67')
      GROUP BY kddept
    `);
    console.log("Depts for TKD accounts 2025:", JSON.stringify(res[0], null, 2));
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

checkTKDDepts();
