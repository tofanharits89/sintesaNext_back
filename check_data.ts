import sequelizeMonev from "./src/config/sequelizeMonev.js";
import { QueryTypes } from "sequelize";

async function checkData() {
  try {
    const data = await sequelizeMonev.query(`
      SELECT * FROM "laporan_2023"."monev_kkp_satker"
      ORDER BY updated_at DESC
      LIMIT 10;
    `, { type: QueryTypes.SELECT });

    console.log("Existing data in monev_kkp_satker (last 10):");
    console.table(data);

  } catch (error) {
    console.error("Error checking data:", error);
  } finally {
    await sequelizeMonev.close();
  }
}

checkData();
