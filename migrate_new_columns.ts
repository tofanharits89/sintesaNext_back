import sequelizeMonev from "./src/config/sequelizeMonev.js";

async function migrate() {
  try {
    console.log("Adding missing columns to laporan_2023.monev_kkp_satker...");
    
    // Add jml_kartu_usul
    await sequelizeMonev.query('ALTER TABLE "laporan_2023"."monev_kkp_satker" ADD COLUMN IF NOT EXISTS jml_kartu_usul integer');
    
    // Add tanggal_ctk_tagihan (using varchar to match existing date columns like tanggal_pks)
    await sequelizeMonev.query('ALTER TABLE "laporan_2023"."monev_kkp_satker" ADD COLUMN IF NOT EXISTS tanggal_ctk_tagihan character varying');
    
    // Add tanggal_jth_tempo
    await sequelizeMonev.query('ALTER TABLE "laporan_2023"."monev_kkp_satker" ADD COLUMN IF NOT EXISTS tanggal_jth_tempo character varying');
    
    console.log("Columns added successfully.");
  } catch (error) {
    console.error("Migration failed:", error);
  } finally {
    await sequelizeMonev.close();
  }
}

migrate();
