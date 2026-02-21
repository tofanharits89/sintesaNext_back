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
