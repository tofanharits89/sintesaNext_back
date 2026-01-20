import sequelizeMonev from "../config/sequelizeMonev.js";

async function initDB() {
  try {
    console.log("Starting DB Initialization for Monev PNBP...");

    // 1. Create Schema
    console.log("Checking/Creating schema 'laporan_2023'...");
    await sequelizeMonev.query('CREATE SCHEMA IF NOT EXISTS "laporan_2023";');
    console.log("Schema 'laporan_2023' verified.");

    // 2. Create Table from DDL
    console.log("Creating table 'monev_pnbp'...");
    await sequelizeMonev.query(`
      CREATE TABLE IF NOT EXISTS "laporan_2023"."monev_pnbp" (
        "id" SERIAL PRIMARY KEY,
        "tahun" char(4),
        "triwulan" char(3),
        "kdkanwil" char(2),
        "nmkanwil" text,
        "kddept" char(3),
        "kdsatker" char(6),
        "nmsatker" varchar(600),
        "target" numeric(21,0) DEFAULT 0,
        "setoran" numeric(21,0) DEFAULT 0,
        "persen_pnbp" numeric(20,4) DEFAULT 0.0000,
        "mp_riil" numeric(21,0) DEFAULT 0,
        "pagu_belanja" numeric(21,0) DEFAULT 0,
        "mp_pnbp" numeric(21,0) DEFAULT 0,
        "kdmppnbp" char(5),
        "real_belanja" numeric(21,0) DEFAULT 0,
        "persen_belanja" numeric(20,4) DEFAULT 0.0000,
        "selisih_belanja_mp_riil" numeric(21,0) DEFAULT 0,
        "nd_kanwil" varchar(400),
        "tgl_surat" date,
        "no_surat" varchar(50),
        "file_surat" varchar(400),
        "ringkasan" text,
        "laporan" varchar(400),
        "tgl_kirim" timestamp(6),
        "tgl_upload_koord" timestamp(6),
        "kesesuaian_pnbp" text,
        "ketepatan_waktu" text,
        "surat_dispensasi" text,
        "kesesuaian_tarif" text,
        "tambahan_kepatuhan" text,
        "kesesuaian_kas" text,
        "kesesuaian_nomor" text,
        "ketepatan_lpj" text,
        "kepatuhan_saldo" text,
        "kesesuaian_transaksi" text,
        "tambahan_pelaporan" text,
        "tren_belanja" text,
        "masalah_penganggaran" text,
        "masalah_kegiatan" text,
        "masalah_regulasi" text,
        "masalah_mp" text,
        "kesesuaian_real_rpd" text,
        "kendala_belanja_lainnya" text,
        "kendala_internal" text,
        "kendala_eksternal" text,
        "kendala_jaringan_app" text,
        "kendala_lokasi" text,
        "kesesuaian_pnbp_target" text,
        "kendala_penerimaan_lainnya" text,
        "rekomendasi" text,
        "created_at" timestamp(6),
        "updated_at" timestamp(6),
        CONSTRAINT "monev_pnbp_unique_key" UNIQUE ("tahun", "triwulan", "kdsatker", "kdmppnbp")
      );
    `);

    // 3. Create Indexes
    await sequelizeMonev.query(`
      CREATE INDEX IF NOT EXISTS "idx2" ON "laporan_2023"."monev_pnbp" USING btree (
        "kddept" ASC, "kdsatker" ASC
      );
      CREATE INDEX IF NOT EXISTS "idx3" ON "laporan_2023"."monev_pnbp" USING btree (
        "triwulan" ASC, "kdkanwil" ASC, "kddept" ASC, "kdsatker" ASC
      );
    `);

    // 4. Create ref_mp_pnbp if needed for join
    await sequelizeMonev.query('CREATE SCHEMA IF NOT EXISTS "dbref";');
    await sequelizeMonev.query(`
      CREATE TABLE IF NOT EXISTS "dbref"."ref_mp_pnbp" (
        "kdmppnbp" VARCHAR(255) PRIMARY KEY,
        "nmmppnbp" VARCHAR(255)
      );
    `);

    console.log("DB Initialization complete.");
    process.exit(0);
  } catch (error) {
    console.error("Database initialization failed:", error);
    process.exit(1);
  }
}

initDB();
