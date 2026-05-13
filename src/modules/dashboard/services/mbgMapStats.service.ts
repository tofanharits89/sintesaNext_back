import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";

export type MbgMapScope = "national" | "province" | "regency";

export type MbgMapStatsData = {
  jumlahsppg: number;
  jumlahpetugas: number;
  jumlahsupplier: number;
  jumlahkelompok: number;
  jumlahpenerima: number;
  jumlahmitra: number;
  sourceProvinceName?: string | null;
};

type ProvinceSummaryRow = {
  wilkode: string;
  nama_provinsi: string;
  jumlahsppg: unknown;
  jumlahpetugas: unknown;
  jumlahsupplier: unknown;
  jumlahkelompok: unknown;
  jumlahpenerima: unknown;
  jumlahmitra: unknown;
  breakdown_kelompok: unknown;
  breakdown_supplier: unknown;
  breakdown_petugas: unknown;
  breakdown_mitra: unknown;
  breakdown_sppg: unknown;
};

const MBG_PROV_SUMMARY_QUERY_LEGACY = `
  SELECT
    wilkode,
    wilnama AS nama_provinsi,
    COALESCE(jumlahsppg, 0) AS jumlahsppg,
    COALESCE(jumlahpetugas, 0) AS jumlahpetugas,
    COALESCE(jumlahsupplier, 0) AS jumlahsupplier,
    COALESCE(jumlahkelompok, 0) AS jumlahkelompok,
    COALESCE(jumlahpenerima, 0) AS jumlahpenerima,
    COALESCE(jumlahmitra, 0) AS jumlahmitra
  FROM data_bgn_2025.data_summary_prov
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

function normalizeName(value?: string | null): string {
  if (!value) return "";

  return value
    .toUpperCase()
    .replace(/\bPROVINSI\b/g, "")
    .replace(/\bKEPULAUAN\b/g, "")
    .replace(/\bKEP\b/g, "")
    .replace(/\bDAERAH\b/g, "")
    .replace(/\bISTIMEWA\b/g, "")
    .replace(/\bKHUSUS\b/g, "")
    .replace(/\bDKI\b/g, "")
    .replace(/\bDI\b/g, "")
    .replace(/[^A-Z0-9]/g, "");
}

function pickProvinceRow(rows: ProvinceSummaryRow[], provinceName?: string | null) {
  const target = normalizeName(provinceName);
  if (!target) return null;

  const exact = rows.find((row) => normalizeName(row.nama_provinsi) === target);
  if (exact) return exact;

  return (
    rows.find((row) => {
      const normalizedRow = normalizeName(row.nama_provinsi);
      return normalizedRow.includes(target) || target.includes(normalizedRow);
    }) ?? null
  );
}

function toStatsData(row: {
  jumlahsppg: unknown;
  jumlahpetugas: unknown;
  jumlahsupplier: unknown;
  jumlahkelompok: unknown;
  jumlahpenerima: unknown;
  jumlahmitra: unknown;
}): MbgMapStatsData {
  return {
    jumlahsppg: toNumber(row.jumlahsppg),
    jumlahpetugas: toNumber(row.jumlahpetugas),
    jumlahsupplier: toNumber(row.jumlahsupplier),
    jumlahkelompok: toNumber(row.jumlahkelompok),
    jumlahpenerima: toNumber(row.jumlahpenerima),
    jumlahmitra: toNumber(row.jumlahmitra),
  };
}

function sumNational(rows: ProvinceSummaryRow[]): MbgMapStatsData {
  return rows.reduce<MbgMapStatsData>(
    (acc, row) => {
      acc.jumlahsppg += toNumber(row.jumlahsppg);
      acc.jumlahpetugas += toNumber(row.jumlahpetugas);
      acc.jumlahsupplier += toNumber(row.jumlahsupplier);
      acc.jumlahkelompok += toNumber(row.jumlahkelompok);
      acc.jumlahpenerima += toNumber(row.jumlahpenerima);
      acc.jumlahmitra += toNumber(row.jumlahmitra);
      return acc;
    },
    {
      jumlahsppg: 0,
      jumlahpetugas: 0,
      jumlahsupplier: 0,
      jumlahkelompok: 0,
      jumlahpenerima: 0,
      jumlahmitra: 0,
    },
  );
}

export type MbgProvChoroplethRow = {
  wilkode: string;
  nama_provinsi: string;
  jumlahsppg: number;
  jumlahpetugas: number;
  jumlahsupplier: number;
  jumlahkelompok: number;
  jumlahpenerima: number;
  jumlahmitra: number;
  breakdown_kelompok?: { category: string; value: number }[];
  breakdown_supplier?: { category: string; value: number }[];
  breakdown_petugas?: { category: string; value: number }[];
  breakdown_mitra?: { category: string; value: number }[];
  breakdown_sppg?: { category: string; value: number }[];
};

export type MbgPenerimaKabRow = {
  provinsi: string;
  kabkota: string;
  penerimakab: number;
  persen_penerimakab: number;
};

function getProvSummaryQuery(year: string): string {
  return `
    SELECT
      combined.nmprov AS nama_provinsi,
      SUM(CASE WHEN type = 'sppg' THEN nilai ELSE 0 END) AS jumlahsppg,
      SUM(CASE WHEN type = 'petugas' THEN nilai ELSE 0 END) AS jumlahpetugas,
      SUM(CASE WHEN type = 'supplier' THEN nilai ELSE 0 END) AS jumlahsupplier,
      SUM(CASE WHEN type = 'kelompok' THEN nilai ELSE 0 END) AS jumlahkelompok,
      SUM(CASE WHEN type = 'penerima' THEN nilai ELSE 0 END) AS jumlahpenerima,
      SUM(CASE WHEN type = 'mitra' THEN nilai ELSE 0 END) AS jumlahmitra,
      (
        SELECT JSON_AGG(d) FROM (
          SELECT jns_kelompok AS category, SUM(nilai) AS value
          FROM data_bgn_2025.a_mbg_kelompok_${year} k2
          WHERE k2.nmprov = combined.nmprov
            AND k2.tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_kelompok_${year})
          GROUP BY jns_kelompok
          ORDER BY value DESC
        ) d
      ) AS breakdown_kelompok,
      (
        SELECT JSON_AGG(d) FROM (
          SELECT jns_supplier AS category, SUM(nilai) AS value
          FROM data_bgn_2025.a_mbg_supplier_${year} s2
          WHERE s2.nmprov = combined.nmprov
            AND s2.tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_supplier_${year})
          GROUP BY jns_supplier
          ORDER BY value DESC
        ) d
      ) AS breakdown_supplier,
      (
        SELECT JSON_AGG(d) FROM (
          SELECT tipe_petugas AS category, SUM(nilai) AS value
          FROM data_bgn_2025.a_mbg_petugas_${year} p2
          WHERE p2.nmprov = combined.nmprov
            AND p2.tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_petugas_${year})
          GROUP BY tipe_petugas
          ORDER BY value DESC
        ) d
      ) AS breakdown_petugas,
      (
        SELECT JSON_AGG(d) FROM (
          SELECT jns_mitra AS category, SUM(nilai) AS value
          FROM data_bgn_2025.a_mbg_mitra_${year} m2
          WHERE m2.nmprov = combined.nmprov
            AND m2.tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_mitra_${year})
          GROUP BY jns_mitra
          ORDER BY value DESC
        ) d
      ) AS breakdown_mitra,
      (
        SELECT JSON_AGG(d) FROM (
          SELECT tipe_sppg AS category, SUM(nilai) AS value
          FROM data_bgn_2025.a_mbg_sppg_${year} sp2
          WHERE sp2.nmprov = combined.nmprov
            AND sp2.tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_sppg_${year})
          GROUP BY tipe_sppg
          ORDER BY value DESC
        ) d
      ) AS breakdown_sppg
    FROM (
      SELECT 'sppg' as type, nmprov, nilai FROM data_bgn_2025.a_mbg_sppg_${year} WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_sppg_${year})
      UNION ALL
      SELECT 'petugas' as type, nmprov, nilai FROM data_bgn_2025.a_mbg_petugas_${year} WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_petugas_${year})
      UNION ALL
      SELECT 'supplier' as type, nmprov, nilai FROM data_bgn_2025.a_mbg_supplier_${year} WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_supplier_${year})
      UNION ALL
      SELECT 'kelompok' as type, nmprov, nilai FROM data_bgn_2025.a_mbg_kelompok_${year} WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_kelompok_${year})
      UNION ALL
      SELECT 'penerima' as type, nmprov, nilai FROM data_bgn_2025.a_mbg_penerima_${year} WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_penerima_${year})
      UNION ALL
      SELECT 'mitra' as type, nmprov, nilai FROM data_bgn_2025.a_mbg_mitra_${year} WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_mitra_${year})
    ) combined
    GROUP BY nmprov
  `;
}

/**
 * Returns per-province indicator data for choropleth map coloring.
 */
export async function fetchMbgMapChoropleth(year: string = "2026"): Promise<MbgProvChoroplethRow[]> {
  const rows = (await sequelizeMonev.query(getProvSummaryQuery(year), {
    type: QueryTypes.SELECT,
  })) as ProvinceSummaryRow[];

  return rows.map((row) => ({
    wilkode: "", // wilkode is not in raw tables, client uses normalizeName fallback
    nama_provinsi: row.nama_provinsi,
    jumlahsppg: toNumber(row.jumlahsppg),
    jumlahpetugas: toNumber(row.jumlahpetugas),
    jumlahsupplier: toNumber(row.jumlahsupplier),
    jumlahkelompok: toNumber(row.jumlahkelompok),
    jumlahpenerima: toNumber(row.jumlahpenerima),
    jumlahmitra: toNumber(row.jumlahmitra),
    breakdown_kelompok: Array.isArray(row.breakdown_kelompok)
      ? (row.breakdown_kelompok as { category: string; value: number }[])
      : undefined,
    breakdown_supplier: Array.isArray(row.breakdown_supplier)
      ? (row.breakdown_supplier as { category: string; value: number }[])
      : undefined,
    breakdown_petugas: Array.isArray(row.breakdown_petugas)
      ? (row.breakdown_petugas as { category: string; value: number }[])
      : undefined,
    breakdown_mitra: Array.isArray(row.breakdown_mitra)
      ? (row.breakdown_mitra as { category: string; value: number }[])
      : undefined,
    breakdown_sppg: Array.isArray(row.breakdown_sppg)
      ? (row.breakdown_sppg as { category: string; value: number }[])
      : undefined,
  }));
}

/**
 * Penerima per kabupaten/kota for a given province.
 */
export async function fetchPenerimaByRegency(prov: string, year: string = "2026"): Promise<MbgPenerimaKabRow[]> {
  const rows = (await sequelizeMonev.query(
    `SELECT
       nmprov    AS provinsi,
       nmkabkota AS kabkota,
       SUM(nilai) AS penerimakab,
       ROUND(
         (SUM(nilai) / NULLIF(SUM(SUM(nilai)) OVER(), 0)) * 100,
         2
       ) AS persen_penerimakab
     FROM data_bgn_2025.a_mbg_penerima_${year}
     WHERE UPPER(TRIM(nmprov)) = UPPER(TRIM(:prov))
       AND tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_penerima_${year})
     GROUP BY nmprov, nmkabkota
     ORDER BY nmkabkota`,
    { type: QueryTypes.SELECT, replacements: { prov } },
  )) as MbgPenerimaKabRow[];

  return rows.map((row) => ({
    provinsi: row.provinsi,
    kabkota: row.kabkota,
    penerimakab: toNumber(row.penerimakab),
    persen_penerimakab: toNumber(row.persen_penerimakab),
  }));
}

export async function fetchMbgMapStats(
  scope: MbgMapScope,
  provinceName?: string | null,
  year: string = "2026",
): Promise<MbgMapStatsData | null> {
  const rows = (await sequelizeMonev.query(getProvSummaryQuery(year), {
    type: QueryTypes.SELECT,
  })) as ProvinceSummaryRow[];

  if (!rows.length) {
    return null;
  }

  if (scope === "national") {
    return sumNational(rows);
  }

  const selected = pickProvinceRow(rows, provinceName);
  if (!selected) {
    return null;
  }

  return {
    ...toStatsData(selected),
    sourceProvinceName: selected.nama_provinsi,
  };
}
