// ─── Request params ───────────────────────────────────────────────────────────

export interface ProfileQueryParams {
  /** Tahun anggaran, e.g. "2026" */
  thang: string;
  /** Kode departemen/BA, e.g. "004" or "000" for all */
  dept: string;
  /** Kode unit eselon-I, e.g. "01" or "00" for all */
  unit: string;
  /** Kode kanwil/provinsi, e.g. "0101" or "00" for all */
  prov: string;
}

// ─── Row types ────────────────────────────────────────────────────────────────

export interface DipaRow {
  kddept: string;
  kdunit: string;
  kdkanwil: string;
  jumlahdipa: number | null;
  pagu: number | null;
  realisasi: number | null;
  blokir: number | null;
}

export interface JenbelRow {
  kddept: string;
  kdunit: string;
  kdkanwil: string;
  jenbel: string;
  persen: number | null;
}

export interface ProgramRow {
  thang: string;
  kddept: string;
  kdunit: string;
  kdprogram: string;
  nmprogram: string | null;
  realisasi: number | null;
  persentase: number | null;
}

export interface PerbandinganRow {
  kddept: string;
  kdunit: string;
  kdkanwil: string;
  thang: string;
  persen: number | null;
}

export interface RpdRow {
  kddept: string;
  kdunit: string;
  kdkanwil: string;
  thang: string;
  renc1: number | null;
  real1: number | null;
  renc2: number | null;
  real2: number | null;
  renc3: number | null;
  real3: number | null;
  renc4: number | null;
  real4: number | null;
  renc5: number | null;
  real5: number | null;
  renc6: number | null;
  real6: number | null;
  renc7: number | null;
  real7: number | null;
  renc8: number | null;
  real8: number | null;
  renc9: number | null;
  real9: number | null;
  renc10: number | null;
  real10: number | null;
  renc11: number | null;
  real11: number | null;
  renc12: number | null;
  real12: number | null;
}

export interface SatkerRow {
  kddept: string;
  kdunit: string;
  kdkanwil: string;
  thang: string;
  kdsatker: string;
  realisasi: number | null;
}

export interface TrenRow {
  kddept: string;
  kdunit: string;
  kdkanwil: string;
  thang: string;
  jan: number | null;
  feb: number | null;
  mar: number | null;
  apr: number | null;
  mei: number | null;
  jun: number | null;
  jul: number | null;
  agt: number | null;
  sep: number | null;
  okt: number | null;
  nov: number | null;
  des: number | null;
}

export interface BkpkRow {
  kddept: string;
  kdunit: string;
  kdkanwil: string;
  thang: string;
  kdbkpk: string;
  realisasi: number | null;
}

export interface DukmanRow {
  kddept: string;
  kdunit: string;
  kdkanwil: string;
  jenis_pagu: string;
  nilai_pagu: number | null;
}

export interface TrenJenbelRow {
  kddept: string;
  kdunit: string;
  kdkanwil: string;
  kdjenbel: string;
  pagu_per_jenbel: number | null;
  persentase_pagu: number | null;
}

export interface IkpaRow {
  thang: string;
  aspek_kualitas_renc: number | null;
  aspek_kualitas_pelaksanaan: number | null;
  aspek_kualitas_hasil: number | null;
}
