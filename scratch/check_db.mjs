import { QueryTypes } from "sequelize";
import sequelizeMonev from "../src/config/sequelizeMonev.js";

async function check() {
  try {
    const tables = await sequelizeMonev.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'data_bgn_2025' AND table_name LIKE 'pdrb%'", { type: QueryTypes.SELECT });
    console.log("Tables:", JSON.stringify(tables, null, 2));

    const pdrbYears = await sequelizeMonev.query("SELECT DISTINCT tahun FROM data_bgn_2025.pdrb_lu_tw_2024", { type: QueryTypes.SELECT });
    console.log("Years in pdrb_lu_tw_2024:", JSON.stringify(pdrbYears, null, 2));

    const ntpYears = await sequelizeMonev.query("SELECT DISTINCT tahun FROM data_bgn_2025.ntp_ntn", { type: QueryTypes.SELECT });
    console.log("Years in ntp_ntn:", JSON.stringify(ntpYears, null, 2));

  } catch (e) {
    console.error(e);
  } finally {
    process.exit();
  }
}
check();
