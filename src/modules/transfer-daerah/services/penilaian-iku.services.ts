import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";
import logger from "../../../config/logger.js";

const TKD_SCHEMA = process.env.TKD_SCHEMA || "tkd";
const tkdTable = (name: string) => `${TKD_SCHEMA}.${name}`;

export interface SimpanMonevKanwilBody {
  ringkasan2: number;
  penyusunan2: number;
  metode2: number;
  kesimpulan2: number;
  kualitasdf2: number;
  kualitasbos2: number;
  kualitasdd2: number;
  ket?: string | null;
  periode: string;
  thang: string;
  kdkanwil: string;
  analisa: string;
  username: string;
}

export interface SimpanLkKppnBody {
  sahlengkap: number;
  sahsesuai: number;
  jelaslengkap: number;
  jelassesuai: number;
  calklengkap: number;
  calksesuai: number;
  tabellengkap: number;
  tabelsesuai: number;
  lamplengkap: number;
  lampsesuai: number;
  username: string;
  kdkppn: string;
  thang: string;
  periode: string;
}

/**
 * Execute an arbitrary SELECT query passed as a base64-encoded string.
 * The query must be a plain SELECT — no semicolons or stacked statements.
 */
export async function executeReferensiQuery(
  encryptedQuery: string,
  username?: string,
): Promise<unknown[]> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(Buffer.from(encryptedQuery, "base64").toString("utf-8"));
  } catch {
    throw new Error("Invalid query encoding");
  }

  const cleaned = decoded.replace(/\n/g, " ").replace(/\s+/g, " ").trim();

  // Basic SQL injection guard: only allow SELECT statements
  if (!/^SELECT\s/i.test(cleaned)) {
    throw new Error("Only SELECT queries are permitted");
  }
  // Block dangerous keywords
  if (
    /\b(INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER|GRANT|REVOKE|EXEC|EXECUTE|XP_|SP_|--|;\/\*)\b/i.test(
      cleaned,
    )
  ) {
    throw new Error("Query contains prohibited keywords");
  }

  logger.info("Executing IKU referensi query", { username, preview: cleaned.slice(0, 120) });

  const rows = await sequelizeMonev.query(cleaned, { type: QueryTypes.SELECT });
  return rows;
}

/**
 * Upsert Kanwil Monev scoring.
 * Analisa I  → table iku_monev_kanwil_i
 * Analisa II → table iku_monev_kanwil_ii
 */
export async function simpanMonevKanwil(data: SimpanMonevKanwilBody): Promise<void> {
  const tableSuffix = data.analisa === "I" ? "i" : "ii";
  const table = tkdTable(`iku_monev_kanwil_${tableSuffix}`);

  const ringkasan = Number(data.ringkasan2);
  const penyusunan = Number(data.penyusunan2);
  const metode = Number(data.metode2);
  const kesimpulan = Number(data.kesimpulan2);
  const kualitasdf = Number(data.kualitasdf2);
  const kualitasbos = Number(data.kualitasbos2);
  const kualitasdd = Number(data.kualitasdd2);

  // hasil formula based on original scoring logic
  // ringkasan max 100 → weight 15, penyusunan max 100 → weight 10, metode max 100 → weight 10
  // kualitas (df+bos+dd) each 50-98, kesimpulan 50-98
  // Simple sum divided proportionally — store components and total
  const kualitas = (kualitasdf + kualitasbos + kualitasdd) / 3;
  const hasil = Number(
    (
      ringkasan * 0.15 +
      penyusunan * 0.1 +
      metode * 0.1 +
      kualitas * 0.5 +
      kesimpulan * 0.15
    ).toFixed(2),
  );

  const sql = `
    INSERT INTO ${table}
      (kdkanwil, thang, periode, ringkasan, penyusunan, metode,
       kualitasdf, kualitasbos, kualitasdd, kesimpulan, ket, hasil, username)
    VALUES
      (:kdkanwil, :thang, :periode, :ringkasan, :penyusunan, :metode,
       :kualitasdf, :kualitasbos, :kualitasdd, :kesimpulan, :ket, :hasil, :username)
    ON CONFLICT (kdkanwil, thang, periode)
    DO UPDATE SET
      ringkasan   = EXCLUDED.ringkasan,
      penyusunan  = EXCLUDED.penyusunan,
      metode      = EXCLUDED.metode,
      kualitasdf  = EXCLUDED.kualitasdf,
      kualitasbos = EXCLUDED.kualitasbos,
      kualitasdd  = EXCLUDED.kualitasdd,
      kesimpulan  = EXCLUDED.kesimpulan,
      ket         = EXCLUDED.ket,
      hasil       = EXCLUDED.hasil,
      username    = EXCLUDED.username
  `;

  logger.info("Simpan monev kanwil", {
    kdkanwil: data.kdkanwil,
    thang: data.thang,
    analisa: data.analisa,
  });

  await sequelizeMonev.query(sql, {
    type: QueryTypes.INSERT,
    replacements: {
      kdkanwil: data.kdkanwil,
      thang: data.thang,
      periode: data.periode,
      ringkasan,
      penyusunan,
      metode,
      kualitasdf,
      kualitasbos,
      kualitasdd,
      kesimpulan,
      ket: data.ket ?? null,
      hasil,
      username: data.username,
    },
  });
}

/**
 * Upsert KPPN LK scoring.
 */
export async function simpanLkKppn(data: SimpanLkKppnBody): Promise<void> {
  const table = tkdTable("iku_lk_kppn");

  // pengesahan kelengkapan max 6, kesesuaian max 10
  // penjelasan kelengkapan max 10, kesesuaian max 10
  // calk kelengkapan max 10, kesesuaian max 30
  // tabel kelengkapan max 5, kesesuaian max 10
  // lampiran kelengkapan max 7, kesesuaian max 8
  const hasil = Number(
    (
      Number(data.sahlengkap) +
      Number(data.sahsesuai) +
      Number(data.jelaslengkap) +
      Number(data.jelassesuai) +
      Number(data.calklengkap) +
      Number(data.calksesuai) +
      Number(data.tabellengkap) +
      Number(data.tabelsesuai) +
      Number(data.lamplengkap) +
      Number(data.lampsesuai)
    ).toFixed(2),
  );

  const sql = `
    INSERT INTO ${table}
      (kdkppn, thang, periode, sahlengkap, sahsesuai,
       jelaslengkap, jelassesuai, calklengkap, calksesuai,
       tabellengkap, tabelsesuai, lamplengkap, lampsesuai, hasil, username)
    VALUES
      (:kdkppn, :thang, :periode, :sahlengkap, :sahsesuai,
       :jelaslengkap, :jelassesuai, :calklengkap, :calksesuai,
       :tabellengkap, :tabelsesuai, :lamplengkap, :lampsesuai, :hasil, :username)
    ON CONFLICT (kdkppn, thang, periode)
    DO UPDATE SET
      sahlengkap   = EXCLUDED.sahlengkap,
      sahsesuai    = EXCLUDED.sahsesuai,
      jelaslengkap = EXCLUDED.jelaslengkap,
      jelassesuai  = EXCLUDED.jelassesuai,
      calklengkap  = EXCLUDED.calklengkap,
      calksesuai   = EXCLUDED.calksesuai,
      tabellengkap = EXCLUDED.tabellengkap,
      tabelsesuai  = EXCLUDED.tabelsesuai,
      lamplengkap  = EXCLUDED.lamplengkap,
      lampsesuai   = EXCLUDED.lampsesuai,
      hasil        = EXCLUDED.hasil,
      username     = EXCLUDED.username
  `;

  logger.info("Simpan LK KPPN", { kdkppn: data.kdkppn, thang: data.thang, periode: data.periode });

  await sequelizeMonev.query(sql, {
    type: QueryTypes.INSERT,
    replacements: {
      kdkppn: data.kdkppn,
      thang: data.thang,
      periode: data.periode,
      sahlengkap: Number(data.sahlengkap),
      sahsesuai: Number(data.sahsesuai),
      jelaslengkap: Number(data.jelaslengkap),
      jelassesuai: Number(data.jelassesuai),
      calklengkap: Number(data.calklengkap),
      calksesuai: Number(data.calksesuai),
      tabellengkap: Number(data.tabellengkap),
      tabelsesuai: Number(data.tabelsesuai),
      lamplengkap: Number(data.lamplengkap),
      lampsesuai: Number(data.lampsesuai),
      hasil,
      username: data.username,
    },
  });
}
