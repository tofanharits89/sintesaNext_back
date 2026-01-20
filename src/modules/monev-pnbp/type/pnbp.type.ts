export interface TayangMonevPnbpParams {
  query: string;
  limit?: string;
  page?: string;
  user?: string;
}

export interface UpdateMonevPnbpBody {
  id: string | number;
  no_surat?: string;
  tgl_surat?: string;
  ringkasan?: string;
}

export interface UpdateLapPnbpBody {
  kdkanwil: string;
  tahun: string;
  triwulan: string;
}

export interface PnbpFiles {
  file_surat?: Express.Multer.File[];
  laporan?: Express.Multer.File[];
  nd_kanwil?: Express.Multer.File[];
}
