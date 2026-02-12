export interface KkpQueryParams {
  tahun?: string;
  triwulan?: string;
  kdkppn?: string;
  kdkanwil?: string;
}

export interface KkpDataResponse {
  bulan: string;
  triwulan: string;
  kddept: string;
  kdsatker: string;
  nmsatker: string;
  bank_penerbit: string;
  jenis_kkp: string;
  jumlah_kartu: number;
  nilai_up_kkp: number;
  porsi_up_kkp_dari_total_up: number;
  total_trans: number;
  nilai_gup_kkp: number;
  tanggal_sp2d: string | null;
  jenis_spm: string | null;
  nomor_sp2d: string | null;
  kode_akun: string | null;
  nilai_trans_sp2d: number;
}
