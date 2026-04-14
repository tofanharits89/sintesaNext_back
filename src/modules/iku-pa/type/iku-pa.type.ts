import { IkuKontrakModel } from "../../../models/Iku-kontrak.js";

export type IkuKontrakSummaryRow = {
  kddept: string;
  nmdept: string;
  subdit: string;
  jenbel: string;
  periode: string;
  kontrak: number;
  pagu: number;
  persentase: number;
  indeks?: number;
};

export type IkuKontrakQuery = {
  subdit?: string;
  seksi?: string;
  kddept?: string;
  kdunit?: string;
  kdsatker?: string;
  jenbel?: string;
  periode?: string;
  search?: string;
  page?: string;
  limit?: string;
};

export type IkuKontrakResponse = {
  result: IkuKontrakModel[];
  page: number;
  limit: number;
  totalPages: number;
  totalRows: number;
};
