import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface LokusRow {
  thang: string;
  PROV: string;
  kdkabkota: string;
  nmkabkota: string;
  kdkanwil: string | null;
  Januari: number | null;
  Februari: number | null;
  Maret: number | null;
  April: number | null;
  Mei: number | null;
  Juni: number | null;
  Juli: number | null;
  Agustus: number | null;
  September: number | null;
  Oktober: number | null;
  November: number | null;
  Desember: number | null;
}

export interface LokusProvinsiData {
  provinsi: string[];
}

export interface LokusDataResponse {
  rows: LokusRow[];
}

// ---------------------------------------------------------------------------
// Fetch distinct province list (optionally filtered by kanwil)
// ---------------------------------------------------------------------------
export async function fetchLokusProvinsi(kdkanwil?: string): Promise<LokusProvinsiData> {
  let sql: string;
  const replacements: Record<string, string> = {};

  if (kdkanwil) {
    sql = `
      SELECT DISTINCT "PROV"
      FROM data_bgn_2025.lokus_mbg_rekap
      WHERE kdkanwil = :kdkanwil
      ORDER BY "PROV"
    `;
    replacements.kdkanwil = kdkanwil;
  } else {
    sql = `
      SELECT DISTINCT "PROV"
      FROM data_bgn_2025.lokus_mbg_rekap
      ORDER BY "PROV"
    `;
  }

  const rows = await sequelizeMonev.query<{ PROV: string }>(sql, {
    replacements,
    type: QueryTypes.SELECT,
  });

  return {
    provinsi: rows.map((r) => r.PROV).filter(Boolean),
  };
}

// ---------------------------------------------------------------------------
// Fetch chart / export data
// ---------------------------------------------------------------------------
export async function fetchLokusData(
  prov: string[],
  tahun: string,
  kdkanwil?: string,
): Promise<LokusDataResponse> {
  const conditions: string[] = [`thang = :tahun`];
  const replacements: Record<string, unknown> = { tahun };

  if (prov.length > 0) {
    // Use IN list via string interpolation (values are user-supplied province
    // names, not arbitrary input, but we still parameterise tahun & kdkanwil)
    const provPlaceholders = prov.map((_, i) => `:prov${i}`).join(", ");
    prov.forEach((p, i) => {
      replacements[`prov${i}`] = p;
    });
    conditions.push(`"PROV" IN (${provPlaceholders})`);
  }

  if (kdkanwil) {
    conditions.push(`kdkanwil = :kdkanwil`);
    replacements.kdkanwil = kdkanwil;
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  const sql = `
    SELECT
      thang,
      "PROV",
      kdkabkota,
      nmkabkota,
      kdkanwil,
      "Januari", "Februari", "Maret", "April",
      "Mei", "Juni", "Juli", "Agustus",
      "September", "Oktober", "November", "Desember"
    FROM data_bgn_2025.lokus_mbg_rekap
    ${whereClause}
    ORDER BY thang, kdkabkota
  `;

  const rows = await sequelizeMonev.query<LokusRow>(sql, {
    replacements,
    type: QueryTypes.SELECT,
  });

  return { rows };
}

// ---------------------------------------------------------------------------
// Export all data (no prov filter)
// ---------------------------------------------------------------------------
export async function fetchLokusExportAll(): Promise<LokusDataResponse> {
  const sql = `
    SELECT
      thang,
      "PROV",
      kdkabkota,
      nmkabkota,
      kdkanwil,
      "Januari", "Februari", "Maret", "April",
      "Mei", "Juni", "Juli", "Agustus",
      "September", "Oktober", "November", "Desember"
    FROM data_bgn_2025.lokus_mbg_rekap
    ORDER BY thang, kdkabkota
  `;

  const rows = await sequelizeMonev.query<LokusRow>(sql, {
    type: QueryTypes.SELECT,
  });

  return { rows };
}
