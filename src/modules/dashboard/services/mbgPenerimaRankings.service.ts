import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";
import { MbgProvRankingsResult, MbgRankedItem } from "../types/index.js";
import logger from "../../../config/logger.js";

function toNumber(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === "number") return value;
  const parsed = parseFloat(String(value));
  return isNaN(parsed) ? 0 : parsed;
}

/**
 * Returns per-province rankings for all indicators.
 */
export const fetchMbgPenerimaRankings = fetchProvRankings;
export async function fetchProvRankings(year: string = "2026"): Promise<MbgProvRankingsResult> {
  const penerimaQuery = `
    WITH latest AS (
      SELECT MAX(tgtarik) AS max_tgtarik
      FROM data_bgn_2025.a_mbg_penerima_${year}
    )
    SELECT
      nmprov AS nama_provinsi,
      COALESCE(SUM(nilai), 0)::numeric AS realisasi_penerima,
      COALESCE(SUM(target), 0)::numeric AS target_penerima,
      CASE 
        WHEN SUM(target) > 0 THEN ROUND((SUM(nilai) / SUM(target)) * 100, 2)
        ELSE 0 
      END AS persen_capaian_target
    FROM data_bgn_2025.a_mbg_penerima_${year}
    WHERE tgtarik = (SELECT max_tgtarik FROM latest)
    GROUP BY nmprov
    ORDER BY realisasi_penerima DESC
  `;

  const buildCategoricalQuery = (table: string, categoryCol: string) => `
    SELECT 
      UPPER(TRIM(ref.name)) AS name, 
      main.${categoryCol} AS category, 
      COALESCE(SUM(main.nilai), 0)::numeric AS val
    FROM data_bgn_2025.${table}_${year} main
    JOIN (
      SELECT DISTINCT nmprov AS name, wilkode 
      FROM data_bgn_2025.a_mbg_penerima_${year}
      WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_penerima_${year})
    ) ref ON main.nmprov = ref.wilkode
    WHERE main.tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.${table}_${year})
    GROUP BY 1, 2
    ORDER BY 1, 3 DESC
  `;

  const sppgQuery = buildCategoricalQuery('a_mbg_sppg', 'tipe_sppg');
  const petugasQuery = buildCategoricalQuery('a_mbg_petugas', 'tipe_petugas');
  const supplierQuery = buildCategoricalQuery('a_mbg_supplier', 'jns_supplier');
  const kelompokQuery = buildCategoricalQuery('a_mbg_kelompok', 'jns_kelompok');
  const mitraQuery = buildCategoricalQuery('a_mbg_mitra', 'jns_mitra');

  const [penerimaRows, sppgRows, petugasRows, supplierRows, kelompokRows, mitraRows] = await Promise.all([
    sequelizeMonev.query(penerimaQuery, { type: QueryTypes.SELECT }) as Promise<any[]>,
    sequelizeMonev.query(sppgQuery, { type: QueryTypes.SELECT }) as Promise<any[]>,
    sequelizeMonev.query(petugasQuery, { type: QueryTypes.SELECT }) as Promise<any[]>,
    sequelizeMonev.query(supplierQuery, { type: QueryTypes.SELECT }) as Promise<any[]>,
    sequelizeMonev.query(kelompokQuery, { type: QueryTypes.SELECT }) as Promise<any[]>,
    sequelizeMonev.query(mitraQuery, { type: QueryTypes.SELECT }) as Promise<any[]>,
  ]);

  const pct = (v: number, t: number) => (t > 0 ? parseFloat(((v / t) * 100).toFixed(2)) : 0);

  const buildBreakdownRanking = (rows: any[]): MbgRankedItem[] => {
    const resultMap = new Map<string, { total: number; breakdown: { category: string; value: number }[] }>();
    let grandTotal = 0;

    for (const r of rows) {
      const name = String(r.name ?? "").trim().toUpperCase();
      if (!name) continue;

      const val = toNumber(r.val);
      grandTotal += val;

      if (!resultMap.has(name)) {
        resultMap.set(name, { total: 0, breakdown: [] });
      }
      const entry = resultMap.get(name)!;
      entry.total += val;
      entry.breakdown.push({ category: String(r.category ?? "Lainnya"), value: val });
    }

    return Array.from(resultMap.entries())
      .map(([name, data]) => ({
        name,
        value: data.total,
        percentage: pct(data.total, grandTotal),
        breakdown: data.breakdown,
      }))
      .sort((a, b) => b.value - a.value);
  };

  const totalRealisasiPenerima = penerimaRows.reduce((s, x) => s + toNumber(x.realisasi_penerima), 0);
  const penerima: MbgRankedItem[] = penerimaRows.map((r) => {
    const val = toNumber(r.realisasi_penerima);
    const target = toNumber(r.target_penerima);
    const attainment = toNumber(r.persen_capaian_target);
    return {
      name: String(r.nama_provinsi ?? ""),
      value: val,
      target: target > 0 ? target : null,
      percentage: pct(val, totalRealisasiPenerima),
      attainment: target > 0 ? attainment : null,
    };
  });

  logger.info(`[fetchProvRankings] counts: penerima=${penerimaRows.length}, sppg=${sppgRows.length}, petugas=${petugasRows.length}, supplier=${supplierRows.length}`);

  return {
    penerima,
    sppg: buildBreakdownRanking(sppgRows),
    petugas: buildBreakdownRanking(petugasRows),
    supplier: buildBreakdownRanking(supplierRows),
    kelompok: buildBreakdownRanking(kelompokRows),
    mitra: buildBreakdownRanking(mitraRows),
  };
}

/**
 * Returns per-regency rankings for all indicators within a specific province.
 */
export async function fetchRegencyRankings(
  provName: string,
  year: string = "2026",
): Promise<MbgProvRankingsResult> {
  const provFilter = "UPPER(TRIM(nmprov)) = UPPER(TRIM(:provName))";

  const penerimaQuery = `
    WITH latest AS (
      SELECT MAX(tgtarik) AS max_tgtarik
      FROM data_bgn_2025.a_mbg_penerima_${year}
    )
    SELECT
      nmkabkota AS name,
      COALESCE(SUM(nilai), 0)::numeric AS total_val
    FROM data_bgn_2025.a_mbg_penerima_${year}
    WHERE ${provFilter}
      AND tgtarik = (SELECT max_tgtarik FROM latest)
    GROUP BY nmkabkota
    ORDER BY total_val DESC
  `;

  const buildCategoricalQuery = (table: string, categoryCol: string) => `
    SELECT 
      UPPER(TRIM(ref.name)) AS name, 
      main.${categoryCol} AS category, 
      COALESCE(SUM(main.nilai), 0)::numeric AS val
    FROM data_bgn_2025.${table}_${year} main
    JOIN (
      SELECT DISTINCT nmkabkota AS name, wilkode 
      FROM data_bgn_2025.a_mbg_penerima_${year}
      WHERE ${provFilter}
        AND tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_penerima_${year})
    ) ref ON main.nmkabkota = ref.wilkode
    WHERE main.${provFilter}
      AND main.tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.${table}_${year})
    GROUP BY 1, 2
    ORDER BY 1, 3 DESC
  `;

  const sppgQuery = buildCategoricalQuery('a_mbg_sppg', 'tipe_sppg');
  const petugasQuery = buildCategoricalQuery('a_mbg_petugas', 'tipe_petugas');
  const supplierQuery = buildCategoricalQuery('a_mbg_supplier', 'jns_supplier');
  const kelompokQuery = buildCategoricalQuery('a_mbg_kelompok', 'jns_kelompok');
  const mitraQuery = buildCategoricalQuery('a_mbg_mitra', 'jns_mitra');

  const [penerimaRows, sppgRows, petugasRows, supplierRows, kelompokRows, mitraRows] = await Promise.all([
    sequelizeMonev.query(penerimaQuery, { type: QueryTypes.SELECT, replacements: { provName } }) as Promise<any[]>,
    sequelizeMonev.query(sppgQuery, { type: QueryTypes.SELECT, replacements: { provName } }) as Promise<any[]>,
    sequelizeMonev.query(petugasQuery, { type: QueryTypes.SELECT, replacements: { provName } }) as Promise<any[]>,
    sequelizeMonev.query(supplierQuery, { type: QueryTypes.SELECT, replacements: { provName } }) as Promise<any[]>,
    sequelizeMonev.query(kelompokQuery, { type: QueryTypes.SELECT, replacements: { provName } }) as Promise<any[]>,
    sequelizeMonev.query(mitraQuery, { type: QueryTypes.SELECT, replacements: { provName } }) as Promise<any[]>,
  ]);

  const pct = (v: number, t: number) => (t > 0 ? parseFloat(((v / t) * 100).toFixed(2)) : 0);

  const buildRanking = (rows: any[], valKey: string): MbgRankedItem[] => {
    const total = rows.reduce((s, r) => s + toNumber(r[valKey]), 0);
    return rows.map((r) => ({
      name: String(r.name ?? ""),
      value: toNumber(r[valKey]),
      percentage: pct(toNumber(r[valKey]), total),
    })).sort((a, b) => b.value - a.value);
  };

  const buildBreakdownRanking = (rows: any[]): MbgRankedItem[] => {
    const resultMap = new Map<string, { total: number; breakdown: { category: string; value: number }[] }>();
    let grandTotal = 0;

    for (const r of rows) {
      const name = String(r.name ?? "").trim().toUpperCase();
      if (!name) continue;

      const val = toNumber(r.val);
      grandTotal += val;

      if (!resultMap.has(name)) {
        resultMap.set(name, { total: 0, breakdown: [] });
      }
      const entry = resultMap.get(name)!;
      entry.total += val;
      entry.breakdown.push({ category: String(r.category ?? "Lainnya"), value: val });
    }

    return Array.from(resultMap.entries())
      .map(([name, data]) => ({
        name,
        value: data.total,
        percentage: pct(data.total, grandTotal),
        breakdown: data.breakdown,
      }))
      .sort((a, b) => b.value - a.value);
  };

  return {
    penerima: buildRanking(penerimaRows, "total_val"),
    sppg: buildBreakdownRanking(sppgRows),
    petugas: buildBreakdownRanking(petugasRows),
    supplier: buildBreakdownRanking(supplierRows),
    kelompok: buildBreakdownRanking(kelompokRows),
    mitra: buildBreakdownRanking(mitraRows),
  };
}
