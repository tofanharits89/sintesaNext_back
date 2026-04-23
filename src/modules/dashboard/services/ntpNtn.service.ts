import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface NtpRow {
  provinsi: string;
  kategori: string;
  jan: number | null;
  feb: number | null;
  mar: number | null;
  apr: number | null;
  mei: number | null;
  jun: number | null;
  jul: number | null;
  aug: number | null;
  sep: number | null;
  okt: number | null;
  nov: number | null;
  des: number | null;
  tahun: string;
  kode_kanwil: string | null;
}

// ---------------------------------------------------------------------------
// Distinct kategori list
// ---------------------------------------------------------------------------
export async function fetchNtpKategori(tahun: string): Promise<string[]> {
  const sql = `
    SELECT DISTINCT kategori
    FROM data_bgn_2025.ntp_ntn
    WHERE tahun = :tahun
    ORDER BY kategori
  `;
  const rows = await sequelizeMonev.query<{ kategori: string }>(sql, {
    replacements: { tahun },
    type: QueryTypes.SELECT,
  });
  return rows.map((r) => r.kategori).filter(Boolean);
}

// ---------------------------------------------------------------------------
// Distinct provinsi list (optionally filtered by kanwil)
// ---------------------------------------------------------------------------
export async function fetchNtpProvinsi(tahun: string, kdkanwil?: string): Promise<string[]> {
  const replacements: Record<string, string> = { tahun };
  let sql: string;

  if (kdkanwil) {
    sql = `
      SELECT DISTINCT provinsi
      FROM data_bgn_2025.ntp_ntn
      WHERE kode_kanwil = :kdkanwil
        AND tahun = :tahun
      ORDER BY provinsi
    `;
    replacements.kdkanwil = kdkanwil;
  } else {
    sql = `
      SELECT DISTINCT provinsi
      FROM data_bgn_2025.ntp_ntn
      WHERE tahun = :tahun
      ORDER BY provinsi
    `;
  }

  const rows = await sequelizeMonev.query<{ provinsi: string }>(sql, {
    replacements,
    type: QueryTypes.SELECT,
  });
  return rows.map((r) => r.provinsi).filter(Boolean);
}

// ---------------------------------------------------------------------------
// Filtered data (provinsi + kategori + tahun + optional kanwil)
// ---------------------------------------------------------------------------
export async function fetchNtpData(
  provinsi: string[],
  kategori: string,
  tahun: string,
  kdkanwil?: string,
): Promise<NtpRow[]> {
  const conditions: string[] = [`tahun = :tahun`, `kategori = :kategori`];
  const replacements: Record<string, unknown> = { tahun, kategori };

  if (provinsi.length > 0) {
    const placeholders = provinsi.map((_, i) => `:prov${i}`).join(", ");
    provinsi.forEach((p, i) => {
      replacements[`prov${i}`] = p;
    });
    conditions.push(`provinsi IN (${placeholders})`);
  }

  if (kdkanwil) {
    conditions.push(`kode_kanwil = :kdkanwil`);
    replacements.kdkanwil = kdkanwil;
  }

  const sql = `
    SELECT *
    FROM data_bgn_2025.ntp_ntn
    WHERE ${conditions.join(" AND ")}
  `;
  return sequelizeMonev.query<NtpRow>(sql, {
    replacements,
    type: QueryTypes.SELECT,
  });
}

// ---------------------------------------------------------------------------
// Export all data
// ---------------------------------------------------------------------------
export async function fetchNtpExport(): Promise<NtpRow[]> {
  const sql = `SELECT * FROM data_bgn_2025.ntp_ntn`;
  return sequelizeMonev.query<NtpRow>(sql, { type: QueryTypes.SELECT });
}
