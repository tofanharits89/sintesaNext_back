import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";

export type MbgPenerimaRankingRow = {
  nama_provinsi: string;
  penerima_manfaat: number;
  persen_penerima: number;
};

const MBG_PENERIMA_RANKINGS_QUERY = `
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
