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
};

const MBG_PROV_SUMMARY_QUERY = `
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
};

export type MbgPenerimaKabRow = {
  provinsi: string;
  kabkota: string;
  penerimakab: number;
  persen_penerimakab: number;
};

/**
 * Returns per-province indicator data for choropleth map coloring.
 * Source: data_bgn_2025.data_summary_prov (all rows).
 */
export async function fetchMbgMapChoropleth(): Promise<MbgProvChoroplethRow[]> {
  const rows = (await sequelizeMonev.query(MBG_PROV_SUMMARY_QUERY, {
    type: QueryTypes.SELECT,
  })) as ProvinceSummaryRow[];

  return rows.map((row) => ({
    wilkode: String(row.wilkode ?? "").trim(),
    nama_provinsi: row.nama_provinsi,
    jumlahsppg: toNumber(row.jumlahsppg),
    jumlahpetugas: toNumber(row.jumlahpetugas),
    jumlahsupplier: toNumber(row.jumlahsupplier),
    jumlahkelompok: toNumber(row.jumlahkelompok),
    jumlahpenerima: toNumber(row.jumlahpenerima),
    jumlahmitra: toNumber(row.jumlahmitra),
  }));
}

/**
 * Penerima per kabupaten/kota for a given province.
 * Source: data_bgn_2025.a_mbg_penerima_2026
 */
export async function fetchPenerimaByRegency(prov: string): Promise<MbgPenerimaKabRow[]> {
  const rows = (await sequelizeMonev.query(
    `SELECT
       nmprov    AS provinsi,
       nmkabkota AS kabkota,
       SUM(nilai) AS penerimakab,
       ROUND(
         (SUM(nilai) / SUM(SUM(nilai)) OVER()) * 100,
         2
       ) AS persen_penerimakab
     FROM data_bgn_2025.a_mbg_penerima_2026
     WHERE UPPER(TRIM(nmprov)) = UPPER(TRIM(:prov))
       AND tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_penerima_2026)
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
): Promise<MbgMapStatsData | null> {
  const rows = (await sequelizeMonev.query(MBG_PROV_SUMMARY_QUERY, {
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
