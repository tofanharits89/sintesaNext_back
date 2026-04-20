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

export async function fetchMbgPenerimaRankings(year: string = "2026"): Promise<MbgPenerimaRankingRow[]> {
  const query = `
    WITH latest AS (
      SELECT MAX(tgtarik) AS max_tgtarik
      FROM data_bgn_2025.a_mbg_petugas_${year}
    ),
    regional AS (
      SELECT
        nmprov AS nama_provinsi,
        COALESCE(SUM(nilai), 0)::numeric AS penerima_manfaat
      FROM data_bgn_2025.a_mbg_penerima_${year}
      WHERE tgtarik = (SELECT max_tgtarik FROM latest)
      GROUP BY nmprov
    ),
    total AS (
      SELECT
        COALESCE(SUM(nilai), 0)::numeric AS total_penerima
      FROM data_bgn_2025.a_mbg_penerima_${year}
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

  const rows = (await sequelizeMonev.query(query, {
    type: QueryTypes.SELECT,
  })) as Array<Record<string, unknown>>;

  return rows.map((row) => ({
    nama_provinsi: String(row.nama_provinsi ?? ""),
    penerima_manfaat: toNumber(row.penerima_manfaat),
    persen_penerima: toNumber(row.persen_penerima),
  }));
}

/**
 * Returns per-province rankings for penerima, sppg, and petugas.
 */
export async function fetchProvRankings(year: string = "2026"): Promise<MbgProvRankingsResult> {
  const query = `
    SELECT
      nmprov AS name,
      SUM(CASE WHEN type = 'sppg' THEN nilai ELSE 0 END) AS sppg_val,
      SUM(CASE WHEN type = 'petugas' THEN nilai ELSE 0 END) AS petugas_val,
      SUM(CASE WHEN type = 'penerima' THEN nilai ELSE 0 END) AS penerima_val
    FROM (
      SELECT 'sppg' as type, nmprov, nilai FROM data_bgn_2025.a_mbg_sppg_${year} WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_sppg_${year})
      UNION ALL
      SELECT 'petugas' as type, nmprov, nilai FROM data_bgn_2025.a_mbg_petugas_${year} WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_petugas_${year})
      UNION ALL
      SELECT 'penerima' as type, nmprov, nilai FROM data_bgn_2025.a_mbg_penerima_${year} WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_penerima_${year})
    ) combined
    GROUP BY nmprov
  `;

  const rows = (await sequelizeMonev.query(query, {
    type: QueryTypes.SELECT,
  })) as any[];

  if (!rows.length) return { penerima: [], sppg: [], petugas: [] };

  const totalPenerima = rows.reduce((s, r) => s + toNumber(r.penerima_val), 0);
  const totalSppg = rows.reduce((s, r) => s + toNumber(r.sppg_val), 0);
  const totalPetugas = rows.reduce((s, r) => s + toNumber(r.petugas_val), 0);

  const pct = (v: number, t: number) => (t > 0 ? parseFloat(((v / t) * 100).toFixed(2)) : 0);

  const penerima: MbgRankedItem[] = [...rows]
    .sort((a, b) => toNumber(b.penerima_val) - toNumber(a.penerima_val))
    .map((r) => ({
      name: String(r.name ?? ""),
      value: toNumber(r.penerima_val),
      percentage: pct(toNumber(r.penerima_val), totalPenerima),
    }))
    .slice(0, 10);

  const sppg: MbgRankedItem[] = [...rows]
    .sort((a, b) => toNumber(b.sppg_val) - toNumber(a.sppg_val))
    .map((r) => ({
      name: String(r.name ?? ""),
      value: toNumber(r.sppg_val),
      percentage: pct(toNumber(r.sppg_val), totalSppg),
    }))
    .slice(0, 10);

  const petugas: MbgRankedItem[] = [...rows]
    .sort((a, b) => toNumber(b.petugas_val) - toNumber(a.petugas_val))
    .map((r) => ({
      name: String(r.name ?? ""),
      value: toNumber(r.petugas_val),
      percentage: pct(toNumber(r.petugas_val), totalPetugas),
    }))
    .slice(0, 10);

  return { penerima, sppg, petugas };
}
