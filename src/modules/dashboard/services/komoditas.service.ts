import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";

// ---------------------------------------------------------------------------
// Types
// Column names in rekap_harga_komoditas use mixed case (capital first letter)
// ---------------------------------------------------------------------------
export interface KomoditasRow {
  Provinsi: string;
  Kategori: string;
  Jan: number | null;
  Feb: number | null;
  Mar: number | null;
  Apr: number | null;
  Mei: number | null;
  Jun: number | null;
  Jul: number | null;
  Agt: number | null;
  Sep: number | null;
  Okt: number | null;
  Nov: number | null;
  Des: number | null;
  tahun: string;
  kode_kanwil: string | null;
}

// ---------------------------------------------------------------------------
// Distinct kategori list
// ---------------------------------------------------------------------------
export async function fetchKomoditasKategori(tahun: string): Promise<string[]> {
  // Column is "Kategori" (capital K) in this table
  const sql = `
    SELECT DISTINCT "Kategori" AS kategori
    FROM data_bgn_2025.rekap_harga_komoditas
    WHERE tahun = :tahun
    ORDER BY "Kategori"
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
export async function fetchKomoditasProvinsi(tahun: string, kdkanwil?: string): Promise<string[]> {
  const replacements: Record<string, string> = { tahun };
  let sql: string;

  if (kdkanwil) {
    sql = `
      SELECT DISTINCT "Provinsi" AS provinsi
      FROM data_bgn_2025.rekap_harga_komoditas
      WHERE kode_kanwil = :kdkanwil
        AND tahun = :tahun
      ORDER BY "Provinsi"
    `;
    replacements.kdkanwil = kdkanwil;
  } else {
    sql = `
      SELECT DISTINCT "Provinsi" AS provinsi
      FROM data_bgn_2025.rekap_harga_komoditas
      WHERE tahun = :tahun
      ORDER BY "Provinsi"
    `;
  }

  const rows = await sequelizeMonev.query<{ provinsi: string }>(sql, {
    replacements,
    type: QueryTypes.SELECT,
  });
  return rows.map((r) => r.provinsi).filter(Boolean);
}

// ---------------------------------------------------------------------------
// Filtered data
// ---------------------------------------------------------------------------
export async function fetchKomoditasData(
  provinsi: string[],
  kategori: string,
  tahun: string,
  kdkanwil?: string,
): Promise<KomoditasRow[]> {
  const conditions: string[] = [`tahun = :tahun`, `"Kategori" = :kategori`];
  const replacements: Record<string, unknown> = { tahun, kategori };

  if (provinsi.length > 0) {
    const placeholders = provinsi.map((_, i) => `:prov${i}`).join(", ");
    provinsi.forEach((p, i) => {
      replacements[`prov${i}`] = p;
    });
    conditions.push(`"Provinsi" IN (${placeholders})`);
  }

  if (kdkanwil) {
    conditions.push(`kode_kanwil = :kdkanwil`);
    replacements.kdkanwil = kdkanwil;
  }

  const sql = `
    SELECT *
    FROM data_bgn_2025.rekap_harga_komoditas
    WHERE ${conditions.join(" AND ")}
  `;
  return sequelizeMonev.query<KomoditasRow>(sql, {
    replacements,
    type: QueryTypes.SELECT,
  });
}

// ---------------------------------------------------------------------------
// Export all data
// ---------------------------------------------------------------------------
export async function fetchKomoditasExport(): Promise<KomoditasRow[]> {
  const sql = `SELECT * FROM data_bgn_2025.rekap_harga_komoditas`;
  return sequelizeMonev.query<KomoditasRow>(sql, { type: QueryTypes.SELECT });
}
