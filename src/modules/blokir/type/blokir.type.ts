export type BlokirMonitoringResponse = {
  result: any[];
  page: number;
  limit: number;
  totalPages: number;
  totalRows: number;
  totalTargetBlokir?: number;
  totalDispenBlokir?: number;
  totalNilaiBlokir?: number;
  totalSisaBlokir?: number;
};

export type BlokirSatkerMonitoringResponse = {
  result: any[];
  page: number;
  limit: number;
  totalPages: number;
  totalRows: number;
};

export type EditDispenBlokirPayload = {
  id: string | number;
  dispensasi_blokir: number;
};

export type EditDispenBlokirResponse = {
  success: boolean;
  message: string;
  data?: any;
};
