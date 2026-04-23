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
export async function fetchSppgKanwil(kdkanwil?: string): Promise<string[]> {
  const replacements: Record<string, string> = {};
  let sql: string;

  if (kdkanwil) {
    sql = `
      SELECT DISTINCT nmprov_sppg
      FROM data_bgn_2025.d_mbg_penerima_2025
      WHERE nmprov_sppg = :kdkanwil
      ORDER BY nmprov_sppg
    `;
    replacements.kdkanwil = kdkanwil;
  } else {
    sql = `
      SELECT DISTINCT nmprov_sppg
      FROM data_bgn_2025.d_mbg_penerima_2025
      ORDER BY nmprov_sppg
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
export async function fetchSppgData(kanwil: string[], kdkanwil?: string): Promise<SppgRawRow[]> {
  if (kanwil.length === 0) return [];

  const placeholders = kanwil.map((_, i) => `:kw${i}`).join(", ");
  const replacements: Record<string, unknown> = {};
  kanwil.forEach((k, i) => {
    replacements[`kw${i}`] = k;
  });

  let whereClause = `WHERE nmprov IN (${placeholders})`;

  if (kdkanwil) {
    whereClause += ` AND kode_kanwil = :kdkanwil`;
    replacements.kdkanwil = kdkanwil;
  }

  const sql = `
    SELECT
      nmprov,
      tgtarik::text AS tgtarik,
      SUM(nilai) AS nilai
    FROM data_bgn_2025.a_mbg_sppg_2025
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
