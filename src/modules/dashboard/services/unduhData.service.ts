import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";

const SCHEMA = "data_bgn_2025";

// Whitelist to prevent SQL injection – only these tables are allowed
const ALLOWED_TABLES = new Set([
  `a_mbg_sppg_2025`,
  `a_mbg_petugas_2025`,
  `a_mbg_supplier_2025`,
  `a_mbg_kelompok_2025`,
  `a_mbg_penerima_2025`,
  `a_mbg_mitra_2025`,
  `a_mbg_sppg_2026`,
  `a_mbg_petugas_2026`,
  `a_mbg_supplier_2026`,
  `a_mbg_kelompok_2026`,
  `a_mbg_penerima_2026`,
  `a_mbg_mitra_2026`,
]);

export async function fetchUnduhData(
  tabel: string,
  dateFrom?: string,
  dateTo?: string,
): Promise<Record<string, unknown>[]> {
  if (!ALLOWED_TABLES.has(tabel)) {
    throw new Error(`Tabel tidak diizinkan: ${tabel}`);
  }

  let sql = `SELECT * FROM ${SCHEMA}.${tabel}`;
  const replacements: Record<string, string> = {};

  if (dateFrom && dateTo) {
    sql += ` WHERE tgtarik BETWEEN :dateFrom AND :dateTo`;
    replacements.dateFrom = dateFrom;
    replacements.dateTo = dateTo;
  } else if (dateFrom) {
    sql += ` WHERE tgtarik >= :dateFrom`;
    replacements.dateFrom = dateFrom;
  } else if (dateTo) {
    sql += ` WHERE tgtarik <= :dateTo`;
    replacements.dateTo = dateTo;
  }

  sql += ` ORDER BY tgtarik ASC`;

  const rows = await sequelizeMonev.query<Record<string, unknown>>(sql, {
    type: QueryTypes.SELECT,
    replacements,
  });

  return rows;
}
