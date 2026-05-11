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
export async function fetchPetugasProvinsi(year: string = "2026", kdkanwil?: string): Promise<string[]> {
  const replacements: Record<string, string> = {};
  let sql: string;

  if (kdkanwil) {
    sql = `
      SELECT DISTINCT prov AS nmprov
      FROM data_bgn_2025.lokus_mbg_rekap
      WHERE kdkanwil = :kdkanwil
      ORDER BY prov
    `;
    replacements.kdkanwil = kdkanwil;
  } else {
    sql = `
      SELECT DISTINCT prov AS nmprov
      FROM data_bgn_2025.lokus_mbg_rekap
      WHERE prov IS NOT NULL
      ORDER BY prov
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
export async function fetchPetugasData(
  provinsi: string,
  year: string = "2026",
  kdkanwil?: string,
): Promise<PetugasRow[]> {
  const replacements: Record<string, string> = { provinsi };
  const whereParts: string[] = [];
  
  whereParts.push(`nmprov = :provinsi`);
  whereParts.push(`tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_petugas_${year})`);

  const sql = `
    SELECT
      tipe_petugas,
      SUM(nilai)::integer AS jumlah
    FROM data_bgn_2025.a_mbg_petugas_${year}
    WHERE ${whereParts.join(" AND ")}
    GROUP BY tipe_petugas
    ORDER BY jumlah DESC
  `;

  const rows = await sequelizeMonev.query<PetugasRow>(sql, {
    replacements,
    type: QueryTypes.SELECT,
  });
  return rows;
}
