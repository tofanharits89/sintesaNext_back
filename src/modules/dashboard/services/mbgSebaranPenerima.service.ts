import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";

const QUERY_2026 = `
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

const QUERY_2025 = `
  WITH latest AS (
    SELECT MAX(tgtarik) AS max_tgtarik
    FROM data_bgn_2025.a_mbg_petugas_2025
  ),
  regional AS (
    SELECT
      nmprov AS nama_provinsi,
      COALESCE(SUM(nilai), 0)::numeric AS penerima_manfaat
    FROM data_bgn_2025.a_mbg_penerima_2025
    WHERE tgtarik = (SELECT max_tgtarik FROM latest)
    GROUP BY nmprov
  ),
  total AS (
    SELECT
      COALESCE(SUM(nilai), 0)::numeric AS total_penerima
    FROM data_bgn_2025.a_mbg_penerima_2025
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

interface ProvRow {
  nama_provinsi: string;
  penerima_manfaat: string | number;
  persen_penerima: string | number;
}

export type SebaranProvItem = {
  nama_provinsi: string;
  penerima2025: number;
  penerima2026: number;
  persen2025: number;
  persen2026: number;
};

export type SebaranPenerimaData = {
  items: SebaranProvItem[];
};

function toNum(v: string | number | null | undefined): number {
  if (v === null || v === undefined) return 0;
  const n = Number(v);
  return isFinite(n) ? n : 0;
}

export async function fetchSebaranPenerima(): Promise<SebaranPenerimaData> {
  const [rows2026, rows2025] = await Promise.all([
    sequelizeMonev.query(QUERY_2026, { type: QueryTypes.SELECT }) as Promise<ProvRow[]>,
    sequelizeMonev.query(QUERY_2025, { type: QueryTypes.SELECT }) as Promise<ProvRow[]>,
  ]);

  // Take top 8 provinces ranked by 2026 penerima
  const top8 = rows2026.slice(0, 8);

  // Build a lookup map for 2025 data
  const map2025 = new Map<string, ProvRow>();
  for (const r of rows2025) {
    map2025.set((r.nama_provinsi ?? "").trim().toUpperCase(), r);
  }

  const items: SebaranProvItem[] = top8.map((r) => {
    const key = (r.nama_provinsi ?? "").trim().toUpperCase();
    const r25 = map2025.get(key);
    return {
      nama_provinsi: r.nama_provinsi,
      penerima2026: toNum(r.penerima_manfaat),
      persen2026: toNum(r.persen_penerima),
      penerima2025: r25 ? toNum(r25.penerima_manfaat) : 0,
      persen2025: r25 ? toNum(r25.persen_penerima) : 0,
    };
  });

  return { items };
}
