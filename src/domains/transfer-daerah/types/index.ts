export interface DauTransaksiQuery {
  thang?: number;
  kdkppn?: string;
  kdpemda?: string;
  bulan?: number;
  page?: number;
  limit?: number;
}

export interface DauDetailTransaksiBody {
  thang: string;
  kdkppn: string;
  kdpemda: string;
  jan?: number;
  peb?: number;
  mar?: number;
  apr?: number;
  mei?: number;
  jun?: number;
  jul?: number;
  ags?: number;
  sep?: number;
  okt?: number;
  nov?: number;
  des?: number;
}

export interface KmkBody {
  no_kmk: string;
  thang: string;
  kdkppn?: string;
  kdpemda?: string;
  jan?: number;
  peb?: number;
  mar?: number;
  apr?: number;
  mei?: number;
  jun?: number;
  jul?: number;
  ags?: number;
  sep?: number;
  okt?: number;
  nov?: number;
  des?: number;
}