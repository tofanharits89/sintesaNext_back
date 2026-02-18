export interface SimpanHarmonRequest {
  id: number;
  thang: string;
  semester: string;
  [key: string]: any;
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
