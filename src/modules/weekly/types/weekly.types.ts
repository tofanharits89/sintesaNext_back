/**
 * Types for Weekly Belanja Negara Report Module
 */

/** Raw row returned from the SQL query */
export interface BelanjaNegaraRawRow {
  uraian: string;

  // 2025 Metrics
  "Pagu 2025": string | number | null;
  "Realisasi 2025 (s.d. Mei)": string | number | null;
  "% Capaian 2025": string | number | null;

  // 2026 Metrics
  "APBN 2026": string | number | null;
  "DIPA 2026": string | number | null;
  "Realisasi s.d. 24 Apr 2026": string | number | null;
  "Realisasi 25-29 Apr 2026": string | number | null;
  "Realisasi s.d. 29 Apr 2026": string | number | null;
  "% thd APBN": string | number | null;
  "% thd DIPA": string | number | null;
  "Sisa Pagu APBN": string | number | null;

  // Growth YoY
  "Growth YoY (%)": string | number | null;
}

/** Normalised row for use in the frontend */
export interface BelanjaNegaraRow {
  uraian: string;

  // 2025
  pagu2025: number | null;
  real2025: number | null;
  pctCapaian2025: number | null;

  // 2026
  apbn2026: number | null;
  dipa2026: number | null;
  realSd24Apr2026: number | null;
  real25_29Apr2026: number | null;
  realSd29Apr2026: number | null;
  pctApbn: number | null;
  pctDipa: number | null;
  sisaPaguApbn: number | null;

  // Growth
  growthYoY: number | null;
}

/** Query parameters accepted by the controller */
export interface BelanjaNegaraQueryParams {
  /** Cut-off date for "s.d." columns in 2026 realisasi, e.g. "2026-04-29" */
  tglAkhir2026?: string;
  /** End of week start date for the "25-29 Apr" range, e.g. "2026-04-25" */
  tglAwal2026?: string;
  /** Cut-off for previous period (2026) "s.d." column, e.g. "2026-04-24" */
  tglSd2026?: string;
  /** Cut-off for YoY comparison in 2025 realisasi, e.g. "2025-04-29" */
  tglYoy2025?: string;
  /** Cut-off for the displayed 2025 realisasi column, e.g. "2025-05-31" */
  tglReal2025?: string;
}
