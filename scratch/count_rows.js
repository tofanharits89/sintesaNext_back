import sequelizeMonev from "../src/config/sequelizeMonev.js";

async function countRows() {
  try {
    const res1 = await sequelizeMonev.query(`SELECT COUNT(*) FROM monev2025.pagu_real_detail_harian_2025`);
    const res2 = await sequelizeMonev.query(`SELECT COUNT(*) FROM monev2025.pagu_real_detail_harian_apbn_2025`);
    console.log("pagu_real_detail_harian_2025 count:", res1[0][0].count);
    console.log("pagu_real_detail_harian_apbn_2025 count:", res2[0][0].count);
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

countRows();
