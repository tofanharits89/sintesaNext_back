import sequelizeMonev from "../src/config/sequelizeMonev.js";

async function check999() {
  try {
    const res = await sequelizeMonev.query(`
      SELECT COUNT(*) 
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025 
      WHERE kddept = '999'
    `);
    console.log("Count BA 999 in dipa_apbn_2025:", res[0][0].count);
    
    const res2 = await sequelizeMonev.query(`
      SELECT COUNT(*) 
      FROM monev2025.pagu_real_detail_harian_apbn_2025 
      WHERE kddept = '999'
    `);
    console.log("Count BA 999 in apbn_2025:", res2[0][0].count);

    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

check999();
