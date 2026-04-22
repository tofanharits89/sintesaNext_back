import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";

// ---------------------------------------------------------------------------
// Types — table: data_bgn_2025.a_mbg_petugas_2025
// Columns: nmprov, kdprov, tipe_petugas, nilai, kode_kanwil
// ---------------------------------------------------------------------------
export interface PetugasRow {
  tipe_petugas: string;
  jumlah: number;
}

// ---------------------------------------------------------------------------
// Distinct provinsi list (optionally filtered by kanwil)
// ---------------------------------------------------------------------------
export async function fetchPetugasProvinsi(kdkanwil?: string): Promise<string[]> {
  const replacements: Record<string, string> = {};
  let sql: string;

  if (kdkanwil) {
    sql = `
      SELECT DISTINCT nmprov
      FROM data_bgn_2025.a_mbg_petugas_2025
      WHERE kode_kanwil = :kdkanwil
      ORDER BY nmprov
    `;
    replacements.kdkanwil = kdkanwil;
  } else {
    sql = `
      SELECT DISTINCT nmprov
      FROM data_bgn_2025.a_mbg_petugas_2025
      ORDER BY nmprov
    `;
  }

  const rows = await sequelizeMonev.query<{ nmprov: string }>(sql, {
    replacements,
    type: QueryTypes.SELECT,
  });
  return rows.map((r) => r.nmprov).filter(Boolean);
}

// ---------------------------------------------------------------------------
// Aggregated data per tipe_petugas for a given province
// ---------------------------------------------------------------------------
export async function fetchPetugasData(provinsi: string, kdkanwil?: string): Promise<PetugasRow[]> {
  const replacements: Record<string, string> = { provinsi };
  let whereClause = `WHERE nmprov = :provinsi`;

  if (kdkanwil) {
    whereClause += ` AND kode_kanwil = :kdkanwil`;
    replacements.kdkanwil = kdkanwil;
  }

  const sql = `
    SELECT
      tipe_petugas,
      SUM(nilai)::integer AS jumlah
    FROM data_bgn_2025.a_mbg_petugas_2025
    ${whereClause}
    GROUP BY tipe_petugas
    ORDER BY jumlah DESC
  `;

  const rows = await sequelizeMonev.query<PetugasRow>(sql, {
    replacements,
    type: QueryTypes.SELECT,
  });
  return rows;
}
