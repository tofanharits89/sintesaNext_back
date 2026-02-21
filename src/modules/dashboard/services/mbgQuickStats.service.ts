import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";

export type MbgQuickStatsData = {
  jumlahsppg: number;
  jumlahpetugas: number;
  jumlahsupplier: number;
  jumlahkelompok: number;
  jumlahpenerima: number;
  jumlahmitra: number;
};

const MBG_QUICK_STATS_QUERY = `
  SELECT
    (SELECT SUM(nilai) FROM data_bgn_2025.a_mbg_sppg_2025 WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_sppg_2025)) AS jumlahsppg,
    (SELECT SUM(nilai) FROM data_bgn_2025.a_mbg_petugas_2025 WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_petugas_2025)) AS jumlahpetugas,
    (SELECT SUM(nilai) FROM data_bgn_2025.a_mbg_supplier_2025 WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_supplier_2025)) AS jumlahsupplier,
    (SELECT SUM(nilai) FROM data_bgn_2025.a_mbg_kelompok_2025 WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_kelompok_2025)) AS jumlahkelompok,
    (SELECT SUM(nilai) FROM data_bgn_2025.a_mbg_penerima_2025 WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_penerima_2025)) AS jumlahpenerima,
    (SELECT SUM(nilai) FROM data_bgn_2025.a_mbg_mitra_2025 WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_mitra_2025)) AS jumlahmitra
`;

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

export async function fetchMbgQuickStats(): Promise<MbgQuickStatsData> {
  const rows = (await sequelizeMonev.query(MBG_QUICK_STATS_QUERY, {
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
  };
}
