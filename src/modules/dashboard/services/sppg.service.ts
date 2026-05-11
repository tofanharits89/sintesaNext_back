import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";

// ---------------------------------------------------------------------------
// Types
// Table sppg data: data_bgn_2025.a_mbg_sppg_2025 (nmprov, tgtarik, nilai, kode_kanwil)
// Table kanwil list: data_bgn_2025.d_mbg_penerima_2025 (nmprov_sppg)
// ---------------------------------------------------------------------------
export interface SppgRawRow {
  nmprov: string;
  tgtarik: string;
  nilai: number;
}

// ---------------------------------------------------------------------------
// Distinct kanwil/province list
// ---------------------------------------------------------------------------
export async function fetchSppgKanwil(year: string = "2026", kdkanwil?: string): Promise<string[]> {
  const replacements: Record<string, string> = {};
  let sql: string;

  if (kdkanwil) {
    sql = `
      SELECT DISTINCT prov AS nmprov_sppg
      FROM data_bgn_2025.lokus_mbg_rekap
      WHERE kdkanwil = :kdkanwil
      ORDER BY prov
    `;
    replacements.kdkanwil = kdkanwil;
  } else {
    sql = `
      SELECT DISTINCT prov AS nmprov_sppg
      FROM data_bgn_2025.lokus_mbg_rekap
      WHERE prov IS NOT NULL
      ORDER BY prov
    `;
  }

  const rows = await sequelizeMonev.query<{ nmprov_sppg: string }>(sql, {
    replacements,
    type: QueryTypes.SELECT,
  });
  return rows.map((r) => r.nmprov_sppg).filter(Boolean);
}

// ---------------------------------------------------------------------------
// Time-series data: sum nilai per nmprov per tgtarik
// ---------------------------------------------------------------------------
export async function fetchSppgData(
  kanwil: string[],
  year: string = "2026",
  kdkanwil?: string,
): Promise<SppgRawRow[]> {
  if (kanwil.length === 0) return [];

  const placeholders = kanwil.map((_, i) => `:kw${i}`).join(", ");
  const replacements: Record<string, unknown> = {};
  kanwil.forEach((k, i) => {
    replacements[`kw${i}`] = k;
  });

  let whereClause = `WHERE nmprov IN (${placeholders})`;

  const sql = `
    SELECT
      nmprov,
      tgtarik::text AS tgtarik,
      SUM(nilai) AS nilai
    FROM data_bgn_2025.a_mbg_sppg_${year}
    ${whereClause}
    GROUP BY nmprov, tgtarik
    ORDER BY tgtarik ASC, nmprov ASC
  `;

  const rows = await sequelizeMonev.query<SppgRawRow>(sql, {
    replacements,
    type: QueryTypes.SELECT,
  });
  return rows;
}
