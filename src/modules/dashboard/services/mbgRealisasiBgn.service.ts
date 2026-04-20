import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";

const MONTH_KEYS = [
  "jan",
  "feb",
  "mar",
  "apr",
  "mei",
  "jun",
  "jul",
  "ags",
  "sep",
  "okt",
  "nov",
  "des",
] as const;

const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Ags",
  "Sep",
  "Okt",
  "Nov",
  "Des",
] as const;

type MonthKey = (typeof MONTH_KEYS)[number];

interface PaguRealRow {
  kddept: string;
  pagu_dipa: string | number;
  jan: string | number;
  feb: string | number;
  mar: string | number;
  apr: string | number;
  mei: string | number;
  jun: string | number;
  jul: string | number;
  ags: string | number;
  sep: string | number;
  okt: string | number;
  nov: string | number;
  des: string | number;
  blokir: string | number;
}

const QUERY_2025 = `
  SELECT a.kddept,
    ROUND(SUM(a.pagu)/1,0)                                                                                  AS PAGU_DIPA,
    ROUND(SUM(real1)/1, 0)                                                                                  AS JAN,
    ROUND(SUM(real1 + real2)/1, 0)                                                                         AS FEB,
    ROUND(SUM(real1 + real2 + real3)/1, 0)                                                                 AS MAR,
    ROUND(SUM(real1 + real2 + real3 + real4)/1, 0)                                                         AS APR,
    ROUND(SUM(real1 + real2 + real3 + real4 + real5)/1, 0)                                                 AS MEI,
    ROUND(SUM(real1 + real2 + real3 + real4 + real5 + real6)/1, 0)                                        AS JUN,
    ROUND(SUM(real1 + real2 + real3 + real4 + real5 + real6 + real7)/1, 0)                                AS JUL,
    ROUND(SUM(real1 + real2 + real3 + real4 + real5 + real6 + real7 + real8)/1, 0)                        AS AGS,
    ROUND(SUM(real1 + real2 + real3 + real4 + real5 + real6 + real7 + real8 + real9)/1, 0)                AS SEP,
    ROUND(SUM(real1 + real2 + real3 + real4 + real5 + real6 + real7 + real8 + real9 + real10)/1, 0)       AS OKT,
    ROUND(SUM(real1 + real2 + real3 + real4 + real5 + real6 + real7 + real8 + real9 + real10 + real11)/1, 0) AS NOV,
    ROUND(SUM(real1 + real2 + real3 + real4 + real5 + real6 + real7 + real8 + real9 + real10 + real11 + real12)/1, 0) AS DES,
    ROUND(SUM(a.blokir)/1,0)                                                                               AS BLOKIR
  FROM monev2025.pagu_real_detail_harian_2025 a
  WHERE a.kddept = '128'
  GROUP BY a.kddept
`;

const QUERY_2026 = `
  SELECT a.kddept,
    ROUND(SUM(a.pagu)/1,0)                                                                                  AS PAGU_DIPA,
    ROUND(SUM(real1)/1, 0)                                                                                  AS JAN,
    ROUND(SUM(real1 + real2)/1, 0)                                                                         AS FEB,
    ROUND(SUM(real1 + real2 + real3)/1, 0)                                                                 AS MAR,
    ROUND(SUM(real1 + real2 + real3 + real4)/1, 0)                                                         AS APR,
    ROUND(SUM(real1 + real2 + real3 + real4 + real5)/1, 0)                                                 AS MEI,
    ROUND(SUM(real1 + real2 + real3 + real4 + real5 + real6)/1, 0)                                        AS JUN,
    ROUND(SUM(real1 + real2 + real3 + real4 + real5 + real6 + real7)/1, 0)                                AS JUL,
    ROUND(SUM(real1 + real2 + real3 + real4 + real5 + real6 + real7 + real8)/1, 0)                        AS AGS,
    ROUND(SUM(real1 + real2 + real3 + real4 + real5 + real6 + real7 + real8 + real9)/1, 0)                AS SEP,
    ROUND(SUM(real1 + real2 + real3 + real4 + real5 + real6 + real7 + real8 + real9 + real10)/1, 0)       AS OKT,
    ROUND(SUM(real1 + real2 + real3 + real4 + real5 + real6 + real7 + real8 + real9 + real10 + real11)/1, 0) AS NOV,
    ROUND(SUM(real1 + real2 + real3 + real4 + real5 + real6 + real7 + real8 + real9 + real10 + real11 + real12)/1, 0) AS DES,
    ROUND(SUM(a.blokir)/1,0)                                                                               AS BLOKIR
  FROM monev2026.pagu_real_detail_harian_2026 a
  WHERE a.kddept = '128'
  GROUP BY a.kddept
`;

export type BgnMonthlyPoint = {
  month: string;
  realisasi2025: number | null;
  realisasi2026: number | null;
};

export type RealisasiBgnData = {
  pagu2025: number;
  pagu2026: number;
  months: BgnMonthlyPoint[];
};

function toNum(v: string | number | null | undefined): number {
  if (v === null || v === undefined) return 0;
  const n = Number(v);
  return isFinite(n) ? n : 0;
}

export async function fetchRealisasiBgn(): Promise<RealisasiBgnData> {
  const [rows2025, rows2026] = await Promise.all([
    sequelizeMonev.query(QUERY_2025, { type: QueryTypes.SELECT }) as Promise<PaguRealRow[]>,
    sequelizeMonev.query(QUERY_2026, { type: QueryTypes.SELECT }) as Promise<PaguRealRow[]>,
  ]);

  const row2025 = rows2025[0] ?? null;
  const row2026 = rows2026[0] ?? null;

  // For current year, only expose months up to today to avoid flat trailing line
  const currentMonth = new Date().getMonth() + 1; // 1-based

  const months: BgnMonthlyPoint[] = MONTH_LABELS.map((label, i) => {
    const key = MONTH_KEYS[i] as MonthKey;
    const monthIndex = i + 1;
    return {
      month: label,
      realisasi2025: row2025 ? toNum(row2025[key]) : null,
      realisasi2026: row2026 && monthIndex <= currentMonth ? toNum(row2026[key]) : null,
    };
  });

  return {
    pagu2025: row2025 ? toNum(row2025.pagu_dipa) : 0,
    pagu2026: row2026 ? toNum(row2026.pagu_dipa) : 0,
    months,
  };
}
