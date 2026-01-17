export interface SimpanHarmonRequest {
  id: number;
  selectedClustersStr: string;
  jenis: string;
  keterangan: string;
}

export interface SimpanUpayaRequest {
  thang: string;
  semester: string;
  kdkanwil: string;
  upaya: string;
}

export interface HarmonisasiQueryRequest {
  queryParams: string;
  limit?: string;
  page?: string;
  user?: string;
}

export interface PaginatedResponse<T> {
  result: T[];
  page: number;
  limit: number;
  totalPages: number;
  totalRows: number;
}
