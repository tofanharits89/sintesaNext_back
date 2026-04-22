import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface PdrbRow {
  provinsi: string;
  kategori: string;
  tw1: number | null;
  tw2: number | null;
  tw3: number | null;
  tw4: number | null;
  tahun: string;
  kode_kanwil: string | null;
}

// ---------------------------------------------------------------------------
// Distinct kategori list
// ---------------------------------------------------------------------------
export async function fetchPdrbKategori(tahun: string): Promise<string[]> {
  const sql = `
    SELECT DISTINCT kategori
    FROM data_bgn_2025.pdrb_lu_tw_2024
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
export async function fetchPdrbProvinsi(tahun: string, kdkanwil?: string): Promise<string[]> {
  const replacements: Record<string, string> = { tahun };
  let sql: string;

  if (kdkanwil) {
    sql = `
      SELECT DISTINCT provinsi
      FROM data_bgn_2025.pdrb_lu_tw_2024
      WHERE kode_kanwil = :kdkanwil
        AND tahun = :tahun
      ORDER BY provinsi
    `;
    replacements.kdkanwil = kdkanwil;
  } else {
    sql = `
      SELECT DISTINCT provinsi
      FROM data_bgn_2025.pdrb_lu_tw_2024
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
export async function fetchPdrbData(
  provinsi: string[],
  kategori: string,
  tahun: string,
  kdkanwil?: string,
): Promise<PdrbRow[]> {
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
    FROM data_bgn_2025.pdrb_lu_tw_2024
    WHERE ${conditions.join(" AND ")}
  `;
  return sequelizeMonev.query<PdrbRow>(sql, {
    replacements,
    type: QueryTypes.SELECT,
  });
}

// ---------------------------------------------------------------------------
// Export all data
// ---------------------------------------------------------------------------
export async function fetchPdrbExport(): Promise<PdrbRow[]> {
  const sql = `SELECT * FROM data_bgn_2025.pdrb_lu_tw_2024`;
  return sequelizeMonev.query<PdrbRow>(sql, { type: QueryTypes.SELECT });
}
