/**
 * Dispensasi Module Types
 * Covers dispensasi_spm, dispensasi_kontrak, dispensasi_tup and their lampiran tables
 */

// === MAIN DISPENSASI RECORDS ===

export interface DispensasiSPM {
  id: number;
  thang: string;
  kddept: string;
  kdunit: string;
  kdsatker: string;
  kdlokasi: string;
  kdkanwil: string;
  kdkppn: string;
  halpermohonan?: string;
  tgpermohonan?: Date;
  nopermohonan: string;
  kd_dispensasi: string;
  tgpersetujuan?: Date;
  nopersetujuan?: string;
  uraian?: string;
  rpata?: string;
  jmlspm?: number;
  file?: string;
  created_at?: Date;
  updated_at?: Date;
}

export interface DispensasiKontrak {
  id: number;
  thang: string;
  kddept: string;
  kdunit: string;
  kdsatker: string;
  kdlokasi: string;
  kdkanwil: string;
  kdkppn: string;
  halpermohonan?: string;
  tgpermohonan?: Date;
  nopermohonan: string;
  kd_dispensasi: string;
  tgpersetujuan?: Date;
  nopersetujuan?: string;
  uraian?: string;
  jmlkontrak?: number;
  file?: string;
  created_at?: Date;
  updated_at?: Date;
}

export interface DispensasiTup {
  id: number;
  thang: string;
  kddept: string;
  kdunit: string;
  kdsatker: string;
  kdlokasi: string;
  kdkanwil: string;
  kdkppn: string;
  halpermohonan?: string;
  tgpermohonan?: Date;
  nopermohonan: string;
  kd_dispensasi: string;
  tgpersetujuan?: Date;
  nopersetujuan?: string;
  uraian?: string;
  jmlup?: number;
  file?: string;
  created_at?: Date;
  updated_at?: Date;
}

// === LAMPIRAN RECORDS ===

export interface LampiranSPM {
  id: number;
  id_dispensasi: number;
  thang: string;
  kdsatker: string;
  tgpermohonan: Date;
  nopermohonan: string;
  nospm: string;
  tgspm: Date;
  nilspm: number;
  nobast?: string;
  tgbast?: Date;
  status?: string;
  cara_upload: string;
  kd_dispensasi?: string;
  created_at?: Date;
  updated_at?: Date;
}

export interface LampiranKontrakDetail {
  id: number;
  id_dispensasi: number;
  thang: string;
  kdsatker: string;
  tgpermohonan: Date;
  nopermohonan: string;
  nokontrak: string;
  tgkontrak: Date;
  nilkontrak: number;
  nobast?: string;
  tgbast?: Date;
  status?: string;
  cara_upload: string;
  kd_dispensasi?: string;
  created_at?: Date;
  updated_at?: Date;
}

export interface LampiranTupDetail {
  id: number;
  id_dispensasi: number;
  thang: string;
  kdsatker: string;
  tgpermohonan: Date;
  nopermohonan: string;
  notup: string;
  tgtup: Date;
  niltup: number;
  nobast?: string;
  tgbast?: Date;
  status?: string;
  cara_upload: string;
  kd_dispensasi?: string;
  created_at?: Date;
  updated_at?: Date;
}

// === QUERY RESPONSE TYPES ===

export interface TayangDispensaiResponse {
  result: any[];
  page: number;
  limit: number;
  totalPages: number;
  totalRows: number;
}

export interface TayangKontrakResponse {
  result: any[];
  page: number;
  limit: number;
  totalPages: number;
  totalRows: number;
}

export interface TayangTupResponse {
  result: any[];
  page: number;
  limit: number;
  totalPages: number;
  totalRows: number;
}

// === MONITORING RESPONSE ===

export interface MonitoringRow {
  kddept: string;
  nmdept?: string;
  kdsatker?: string;
  nmsatker?: string;
  jumlah_dispen_spm?: number;
  total_nilai_spm?: number;
  jumlah_dispen_kontrak?: number;
  total_nilai_kontrak?: number;
  jumlah_dispen_tup?: number;
  total_nilai_tup?: number;
  total_nilai_keseluruhan?: number;
}

export interface TayangMonitoringResponse {
  result: MonitoringRow[];
  grandTotal: {
    jumlah_dispen_spm: number;
    total_nilai_spm: number;
    jumlah_dispen_kontrak: number;
    total_nilai_kontrak: number;
    jumlah_dispen_tup: number;
    total_nilai_tup: number;
    total_nilai_keseluruhan: number;
  };
}

// === FILTER/REFERENCE OPTIONS ===

export interface DispensasiFilterOptions {
  tahunList: string[];
  jenisList: Array<{ kdDispen: string; nmDispen: string }>;
  satkerList: Array<{ kdsatker: string; nmsatker: string }>;
  departemenList: Array<{ kddept: string; nmdept: string }>;
}

export interface SatkerInfo {
  kddept: string;
  kdunit: string;
  kdlokasi: string;
  kdkppn: string;
  kdkanwil?: string;
}

// === REQUEST PAYLOAD TYPES ===

export interface SimplanDispensasiPayload {
  tahun: string;
  tanggalPermohonan: string;
  nomorPermohonan: string;
  dispen: string;
  satker: string;
  alasan2: string;
  tanggalPersetujuan: string;
  nomorPersetujuan: string;
  jenis: string; // '01' (SPM/BIASA), '03' (SPM/RPATA), '02' (Kontrak), '04' (TUP)
  file?: Express.Multer.File;
}

export interface SimplanSPMPayload {
  formRows: Array<{
    nospm: string;
    tgspm: string;
    nilaispm: number;
    nobast?: string;
    tglbast?: string;
    status?: string;
  }>;
  id: number;
  tahun: string;
}

export interface SimplanLampiranKontrakPayload {
  formRows: Array<{
    nokontrak: string;
    tgkontrak: string;
    nilkontrak: number;
    nobast?: string;
    tgbast?: string;
    status?: string;
  }>;
  id: number;
  tahun: string;
}

export interface SimplanLampiranTupPayload {
  formRows: Array<{
    notup: string;
    tgtup: string;
    niltup: number;
    nobast?: string;
    tgbast?: string;
    status?: string;
  }>;
  id: number;
  tahun: string;
}

// === API RESPONSE TYPES ===

export interface ApiSuccessResponse<T = any> {
  message: string;
  data?: T;
  result?: any[];
  page?: number;
  limit?: number;
  totalPages?: number;
  totalRows?: number;
}

export interface ApiErrorResponse {
  error?: string;
  msg?: string;
  message?: string;
  code?: number;
}
