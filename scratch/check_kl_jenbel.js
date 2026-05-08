import sequelizeMonev from "../src/config/sequelizeMonev.js";

async function checkKLJenbel() {
  try {
    const res = await sequelizeMonev.query(`
      SELECT LEFT(kdakun, 2) as jenbel, COUNT(*) 
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025 
      WHERE kddept != '999'
      GROUP BY LEFT(kdakun, 2)
    `);
    console.log("Jenbel for K/L 2025:", JSON.stringify(res[0], null, 2));
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

checkKLJenbel();
