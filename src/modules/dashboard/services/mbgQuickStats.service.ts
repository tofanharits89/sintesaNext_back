import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";

export type MbgQuickStatsData = {
  jumlahsppg: number;
  jumlahpetugas: number;
  jumlahsupplier: number;
  jumlahkelompok: number;
  jumlahpenerima: number;
  jumlahmitra: number;
  breakdown_kelompok?: { category: string; value: number }[];
};

function toNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  return 0;
}

export async function fetchMbgQuickStats(year: string = "2026"): Promise<MbgQuickStatsData> {
  const query = `
    SELECT
      (SELECT SUM(nilai) FROM data_bgn_2025.a_mbg_sppg_${year} WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_sppg_${year})) AS jumlahsppg,
      (SELECT SUM(nilai) FROM data_bgn_2025.a_mbg_petugas_${year} WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_petugas_${year})) AS jumlahpetugas,
      (SELECT SUM(nilai) FROM data_bgn_2025.a_mbg_supplier_${year} WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_supplier_${year})) AS jumlahsupplier,
      (SELECT SUM(nilai) FROM data_bgn_2025.a_mbg_kelompok_${year} WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_kelompok_${year})) AS jumlahkelompok,
      (SELECT SUM(nilai) FROM data_bgn_2025.a_mbg_penerima_${year} WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_penerima_${year})) AS jumlahpenerima,
      (SELECT SUM(nilai) FROM data_bgn_2025.a_mbg_mitra_${year} WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_mitra_${year})) AS jumlahmitra,
      (
        SELECT JSON_AGG(d) FROM (
          SELECT jns_kelompok AS category, SUM(nilai) AS value
          FROM data_bgn_2025.a_mbg_kelompok_${year}
          WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_kelompok_${year})
          GROUP BY jns_kelompok
          ORDER BY value DESC
        ) d
      ) AS breakdown_kelompok
  `;

  const rows = (await sequelizeMonev.query(query, {
    type: QueryTypes.SELECT,
  })) as Array<Record<string, unknown>>;

  const row = rows[0] || {};

  return {
    jumlahsppg: toNumber(row.jumlahsppg),
    jumlahpetugas: toNumber(row.jumlahpetugas),
    jumlahsupplier: toNumber(row.jumlahsupplier),
    jumlahkelompok: toNumber(row.jumlahkelompok),
    jumlahpenerima: toNumber(row.jumlahpenerima),
    jumlahmitra: toNumber(row.jumlahmitra),
    breakdown_kelompok: Array.isArray(row.breakdown_kelompok)
      ? (row.breakdown_kelompok as { category: string; value: number }[])
      : undefined,
  };
}
