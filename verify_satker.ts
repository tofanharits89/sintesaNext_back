import sequelizeMonev from "./src/config/sequelizeMonev.js";
import { QueryTypes } from "sequelize";

async function verifySatker() {
  try {
    const kdsatker = '019653';
    const tahun = '2026';
    
    console.log(`Checking satker ${kdsatker} for tahun ${tahun}...`);

    const satkerTable = await sequelizeMonev.query(`
      SELECT kdsatker, tahun, nomor_pks, jml_kartu_usul, tanggal_ctk_tagihan, tanggal_jth_tempo
      FROM "laporan_2023"."monev_kkp_satker"
      WHERE TRIM(kdsatker) = :kdsatker AND tahun = :tahun
    `, {
      type: QueryTypes.SELECT,
      replacements: { kdsatker, tahun }
    });
    console.log("Satker table data:", satkerTable);

  } catch (error) {
    console.error("Error verifying satker:", error);
  } finally {
    await sequelizeMonev.close();
  }
}

verifySatker();
