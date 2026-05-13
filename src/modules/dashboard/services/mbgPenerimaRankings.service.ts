import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";
import logger from "../../../config/logger.js";

export type MbgPenerimaRankingRow = {
  nama_provinsi: string;
  penerima_manfaat: number;
  persen_penerima: number;
};

export type MbgProvRankingsResult = {
  penerima: MbgRankedItem[];
  sppg: MbgRankedItem[];
  petugas: MbgRankedItem[];
  supplier: MbgRankedItem[];
  kelompok: MbgRankedItem[];
  mitra: MbgRankedItem[];
};

export type MbgRankedItem = {
  name: string;
  value: number;
  percentage: number;
  target?: number | null;
  attainment?: number | null;
  breakdown?: { category: string; value: number }[];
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

export async function fetchMbgPenerimaRankings(
  year: string = "2026",
): Promise<MbgPenerimaRankingRow[]> {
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
 * Returns per-province rankings for penerima, sppg, petugas, supplier, kelompok, mitra.
 * All queries are driven from the raw data tables (not reference tables) so every province
 * that appears on the map also appears in the rankings.
 */
export async function fetchProvRankings(year: string = "2026"): Promise<MbgProvRankingsResult> {
  // ── 1. Penerima: realisasi + optional target joined via kdprov ────────────
  // Driven from the raw penerima table so no province is dropped.
  // target_penerima is joined optionally (LEFT JOIN from realisasi side).
  const penerimaQuery = `
    WITH latest AS (
      SELECT MAX(tgtarik) AS max_tgtarik
      FROM data_bgn_2025.a_mbg_penerima_${year}
    ),
    realisasi_data AS (
      SELECT
        kdprov,
        nmprov,
        COALESCE(SUM(nilai), 0)::numeric AS realisasi_penerima
      FROM data_bgn_2025.a_mbg_penerima_${year}
      WHERE tgtarik = (SELECT max_tgtarik FROM latest)
      GROUP BY kdprov, nmprov
    ),
    target_data AS (
      SELECT
        kdprov,
        COALESCE(
          NULLIF(REGEXP_REPLACE(TRIM(total), '[^0-9]', '', 'g'), '')::numeric,
          0
        ) AS target_penerima
      FROM data_bgn_2025.target_penerima
    )
    SELECT
      r.nmprov AS nama_provinsi,
      r.realisasi_penerima,
      COALESCE(t.target_penerima, 0) AS target_penerima,
      ROUND(
        (r.realisasi_penerima / NULLIF(COALESCE(t.target_penerima, 0), 0)) * 100,
        2
      ) AS persen_capaian_target
    FROM realisasi_data r
    LEFT JOIN target_data t ON r.kdprov::text = t.kdprov::text
    ORDER BY r.realisasi_penerima DESC
  `;

  // ── 2. SPPG + Petugas: from UNION query ──────────────────────────────────
  const sppgPetugasQuery = `
    SELECT
      nmprov AS name,
      SUM(CASE WHEN type = 'sppg'    THEN nilai ELSE 0 END) AS sppg_val,
      SUM(CASE WHEN type = 'petugas' THEN nilai ELSE 0 END) AS petugas_val
    FROM (
      SELECT 'sppg'    AS type, nmprov, nilai FROM data_bgn_2025.a_mbg_sppg_${year}    WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_sppg_${year})
      UNION ALL
      SELECT 'petugas' AS type, nmprov, nilai FROM data_bgn_2025.a_mbg_petugas_${year} WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_petugas_${year})
    ) combined
    GROUP BY nmprov
  `;

  // ── 3. Supplier, Kelompok, Mitra: simple per-province aggregates ──────────
  const makeSimpleQuery = (table: string) => `
    SELECT nmprov AS name, COALESCE(SUM(nilai), 0)::numeric AS total_val
    FROM data_bgn_2025.${table}_${year}
    WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.${table}_${year})
    GROUP BY nmprov
    ORDER BY total_val DESC
  `;

  const kelompokQuery = `
    SELECT nmprov AS name, jns_kelompok AS category, COALESCE(SUM(nilai), 0)::numeric AS val
    FROM data_bgn_2025.a_mbg_kelompok_${year}
    WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_kelompok_${year})
    GROUP BY nmprov, jns_kelompok
    ORDER BY nmprov, val DESC
  `;

  const [penerimaRows, sppgRows, supplierRows, kelompokRows, mitraRows] = await Promise.all([
    sequelizeMonev.query(penerimaQuery, { type: QueryTypes.SELECT }) as Promise<any[]>,
    sequelizeMonev.query(sppgPetugasQuery, { type: QueryTypes.SELECT }) as Promise<any[]>,
    sequelizeMonev.query(makeSimpleQuery("a_mbg_supplier"), { type: QueryTypes.SELECT }) as Promise<any[]>,
    sequelizeMonev.query(kelompokQuery, { type: QueryTypes.SELECT }) as Promise<any[]>,
    sequelizeMonev.query(makeSimpleQuery("a_mbg_mitra"), { type: QueryTypes.SELECT }) as Promise<any[]>,
  ]);

  const pct = (v: number, t: number) => (t > 0 ? parseFloat(((v / t) * 100).toFixed(2)) : 0);

  // ── Penerima items ────────────────────────────────────────────────────────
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

  logger.info(
    `[fetchProvRankings] penerima rows=${penerimaRows.length}, sample=${JSON.stringify(penerima.slice(0, 2))}`,
  );

  // ── SPPG + Petugas items ──────────────────────────────────────────────────
  const totalSppg = sppgRows.reduce((s, r) => s + toNumber(r.sppg_val), 0);
  const totalPetugas = sppgRows.reduce((s, r) => s + toNumber(r.petugas_val), 0);

  const sppg: MbgRankedItem[] = [...sppgRows]
    .sort((a, b) => toNumber(b.sppg_val) - toNumber(a.sppg_val))
    .map((r) => ({
      name: String(r.name ?? ""),
      value: toNumber(r.sppg_val),
      percentage: pct(toNumber(r.sppg_val), totalSppg),
    }));

  const petugas: MbgRankedItem[] = [...sppgRows]
    .sort((a, b) => toNumber(b.petugas_val) - toNumber(a.petugas_val))
    .map((r) => ({
      name: String(r.name ?? ""),
      value: toNumber(r.petugas_val),
      percentage: pct(toNumber(r.petugas_val), totalPetugas),
    }));

  // ── Supplier, Kelompok, Mitra items ──────────────────────────────────────
  const buildSimpleRanking = (rows: any[]): MbgRankedItem[] => {
    const total = rows.reduce((s, r) => s + toNumber(r.total_val), 0);
    return rows.map((r) => ({
      name: String(r.name ?? ""),
      value: toNumber(r.total_val),
      percentage: pct(toNumber(r.total_val), total),
    }));
  };

  const buildBreakdownRanking = (rows: any[]): MbgRankedItem[] => {
    const resultMap = new Map<string, { total: number; breakdown: { category: string; value: number }[] }>();
    let grandTotal = 0;

    for (const r of rows) {
      const name = String(r.name ?? "");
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

  const supplier = buildSimpleRanking(supplierRows);
  const kelompok = buildBreakdownRanking(kelompokRows);
  const mitra = buildSimpleRanking(mitraRows);

  return { penerima, sppg, petugas, supplier, kelompok, mitra };
}

/**
 * Returns per-regency rankings for all indicators within a specific province.
 */
export async function fetchRegencyRankings(
  provName: string,
  year: string = "2026",
): Promise<MbgProvRankingsResult> {
  const provFilter = "UPPER(TRIM(nmprov)) = UPPER(TRIM(:provName))";

  // 1. Penerima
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

  // 2. SPPG + Petugas
  const sppgPetugasQuery = `
    WITH latest_sppg AS (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_sppg_${year}),
         latest_petugas AS (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_petugas_${year})
    SELECT
      nmkabkota AS name,
      SUM(CASE WHEN type = 'sppg'    THEN nilai ELSE 0 END) AS sppg_val,
      SUM(CASE WHEN type = 'petugas' THEN nilai ELSE 0 END) AS petugas_val
    FROM (
      SELECT 'sppg'    AS type, nmkabkota, nilai FROM data_bgn_2025.a_mbg_sppg_${year}    WHERE ${provFilter} AND tgtarik = (SELECT * FROM latest_sppg)
      UNION ALL
      SELECT 'petugas' AS type, nmkabkota, nilai FROM data_bgn_2025.a_mbg_petugas_${year} WHERE ${provFilter} AND tgtarik = (SELECT * FROM latest_petugas)
    ) combined
    GROUP BY nmkabkota
  `;

  // 3. Supplier, Kelompok, Mitra
  const makeSimpleQuery = (table: string) => `
    WITH latest AS (
      SELECT MAX(tgtarik) AS max_tgtarik
      FROM data_bgn_2025.${table}_${year}
    )
    SELECT nmkabkota AS name, COALESCE(SUM(nilai), 0)::numeric AS total_val
    FROM data_bgn_2025.${table}_${year}
    WHERE ${provFilter}
      AND tgtarik = (SELECT max_tgtarik FROM latest)
    GROUP BY nmkabkota
    ORDER BY total_val DESC
  `;

  const kelompokQuery = `
    WITH latest AS (
      SELECT MAX(tgtarik) AS max_tgtarik
      FROM data_bgn_2025.a_mbg_kelompok_${year}
    )
    SELECT nmkabkota AS name, jns_kelompok AS category, COALESCE(SUM(nilai), 0)::numeric AS val
    FROM data_bgn_2025.a_mbg_kelompok_${year}
    WHERE ${provFilter}
      AND tgtarik = (SELECT max_tgtarik FROM latest)
    GROUP BY nmkabkota, jns_kelompok
    ORDER BY nmkabkota, val DESC
  `;

  const [penerimaRows, sppgRows, supplierRows, kelompokRows, mitraRows] = await Promise.all([
    sequelizeMonev.query(penerimaQuery, {
      type: QueryTypes.SELECT,
      replacements: { provName },
    }) as Promise<any[]>,
    sequelizeMonev.query(sppgPetugasQuery, {
      type: QueryTypes.SELECT,
      replacements: { provName },
    }) as Promise<any[]>,
    sequelizeMonev.query(makeSimpleQuery("a_mbg_supplier"), {
      type: QueryTypes.SELECT,
      replacements: { provName },
    }) as Promise<any[]>,
    sequelizeMonev.query(kelompokQuery, {
      type: QueryTypes.SELECT,
      replacements: { provName },
    }) as Promise<any[]>,
    sequelizeMonev.query(makeSimpleQuery("a_mbg_mitra"), {
      type: QueryTypes.SELECT,
      replacements: { provName },
    }) as Promise<any[]>,
  ]);

  const pct = (v: number, t: number) => (t > 0 ? parseFloat(((v / t) * 100).toFixed(2)) : 0);

  const buildRanking = (rows: any[], valKey: string): MbgRankedItem[] => {
    const total = rows.reduce((s, r) => s + toNumber(r[valKey]), 0);
    return rows
      .map((r) => ({
        name: String(r.name ?? ""),
        value: toNumber(r[valKey]),
        percentage: pct(toNumber(r[valKey]), total),
      }))
      .sort((a, b) => b.value - a.value);
  };

  const buildBreakdownRanking = (rows: any[]): MbgRankedItem[] => {
    const resultMap = new Map<string, { total: number; breakdown: { category: string; value: number }[] }>();
    let grandTotal = 0;

    for (const r of rows) {
      const name = String(r.name ?? "");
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
    sppg: buildRanking(sppgRows, "sppg_val"),
    petugas: buildRanking(sppgRows, "petugas_val"),
    supplier: buildRanking(supplierRows, "total_val"),
    kelompok: buildBreakdownRanking(kelompokRows),
    mitra: buildRanking(mitraRows, "total_val"),
  };
}
