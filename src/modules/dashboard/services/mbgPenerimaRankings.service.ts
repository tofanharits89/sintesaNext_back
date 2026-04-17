import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";

export type MbgPenerimaRankingRow = {
  nama_provinsi: string;
  penerima_manfaat: number;
  persen_penerima: number;
};

export type MbgProvRankingsResult = {
  penerima: MbgRankedItem[];
  sppg: MbgRankedItem[];
  petugas: MbgRankedItem[];
};

export type MbgRankedItem = {
  name: string;
  value: number;
  percentage: number;
};

const MBG_PENERIMA_RANKINGS_QUERY = `
  WITH latest AS (
    SELECT MAX(tgtarik) AS max_tgtarik
    FROM data_bgn_2025.a_mbg_petugas_2026
  ),
  regional AS (
    SELECT
      nmprov AS nama_provinsi,
      COALESCE(SUM(nilai), 0)::numeric AS penerima_manfaat
    FROM data_bgn_2025.a_mbg_penerima_2026
    WHERE tgtarik = (SELECT max_tgtarik FROM latest)
    GROUP BY nmprov
  ),
  total AS (
    SELECT
      COALESCE(SUM(nilai), 0)::numeric AS total_penerima
    FROM data_bgn_2025.a_mbg_penerima_2026
    WHERE tgtarik = (SELECT max_tgtarik FROM latest)
  )
  SELECT
    r.nama_provinsi,
    r.penerima_manfaat,
    ROUND((r.penerima_manfaat / NULLIF(t.total_penerima, 0)) * 100, 2) AS persen_penerima
  FROM regional r
  CROSS JOIN total t
  ORDER BY r.penerima_manfaat DESC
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

export async function fetchMbgPenerimaRankings(): Promise<MbgPenerimaRankingRow[]> {
  const rows = (await sequelizeMonev.query(MBG_PENERIMA_RANKINGS_QUERY, {
    type: QueryTypes.SELECT,
  })) as Array<Record<string, unknown>>;

  return rows.map((row) => ({
    nama_provinsi: String(row.nama_provinsi ?? ""),
    penerima_manfaat: toNumber(row.penerima_manfaat),
    persen_penerima: toNumber(row.persen_penerima),
  }));
}

const MBG_PROV_RANKINGS_QUERY = `
  SELECT
    wilnama                                    AS nama_provinsi,
    COALESCE(jumlahsppg, 0)                   AS jumlahsppg,
    COALESCE(jumlahpetugas, 0)                AS jumlahpetugas,
    COALESCE(jumlahpenerima, 0)               AS jumlahpenerima
  FROM data_bgn_2025.data_summary_prov
  ORDER BY jumlahpenerima DESC
`;

/**
 * Returns per-province rankings for penerima, sppg, and petugas from data_summary_prov.
 * Percentages are computed as (province value / national total) * 100.
 */
export async function fetchProvRankings(): Promise<MbgProvRankingsResult> {
  const rows = (await sequelizeMonev.query(MBG_PROV_RANKINGS_QUERY, {
    type: QueryTypes.SELECT,
  })) as Array<Record<string, unknown>>;

  if (!rows.length) return { penerima: [], sppg: [], petugas: [] };

  const totalPenerima = rows.reduce((s, r) => s + toNumber(r.jumlahpenerima), 0);
  const totalSppg = rows.reduce((s, r) => s + toNumber(r.jumlahsppg), 0);
  const totalPetugas = rows.reduce((s, r) => s + toNumber(r.jumlahpetugas), 0);

  const pct = (v: number, t: number) => (t > 0 ? parseFloat(((v / t) * 100).toFixed(2)) : 0);

  const penerima: MbgRankedItem[] = [...rows]
    .sort((a, b) => toNumber(b.jumlahpenerima) - toNumber(a.jumlahpenerima))
    .map((r) => ({
      name: String(r.nama_provinsi ?? ""),
      value: toNumber(r.jumlahpenerima),
      percentage: pct(toNumber(r.jumlahpenerima), totalPenerima),
    }));

  const sppg: MbgRankedItem[] = [...rows]
    .sort((a, b) => toNumber(b.jumlahsppg) - toNumber(a.jumlahsppg))
    .map((r) => ({
      name: String(r.nama_provinsi ?? ""),
      value: toNumber(r.jumlahsppg),
      percentage: pct(toNumber(r.jumlahsppg), totalSppg),
    }));

  const petugas: MbgRankedItem[] = [...rows]
    .sort((a, b) => toNumber(b.jumlahpetugas) - toNumber(a.jumlahpetugas))
    .map((r) => ({
      name: String(r.nama_provinsi ?? ""),
      value: toNumber(r.jumlahpetugas),
      percentage: pct(toNumber(r.jumlahpetugas), totalPetugas),
    }));

  return { penerima, sppg, petugas };
}
