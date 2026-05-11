import { QueryTypes } from "sequelize";
import sequelizeMonev from "../src/config/sequelizeMonev.js";

async function check() {
  try {
    const kYears = await sequelizeMonev.query("SELECT DISTINCT tahun FROM data_bgn_2025.rekap_harga_komoditas", { type: QueryTypes.SELECT });
    console.log("Years in rekap_harga_komoditas:", JSON.stringify(kYears, null, 2));

  } catch (e) {
    console.error(e);
  } finally {
    process.exit();
  }
}
check();
