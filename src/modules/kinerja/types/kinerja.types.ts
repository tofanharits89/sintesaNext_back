export interface KinerjaQueryParams {
  thang: string;
  dept: string;
  periode: string;
}

export interface IsuRow {
  id: number;
  thang: string;
  kddept: string;
  nmdept: string;
  periode: string;
  username: string;
  isu: string;
  createdAt: string;
}

export interface TrenRow {
  tabel: string;
  thang: string;
  kddept: string;
  periode: string;
  username: string;
  isu: string;
  createdAt: string;
}

export interface OutputRow {
  id_output: number;
  idedit: number;
  namaoutput: string;
  catatan: string;
  tahun: string;
  pagu: string;
  realisasi: string;
  persen: string;
  username: string;
  createdAt: string;
}

export interface TemuanRow {
  id_temuan: number;
  id: number;
  idtemuan: number;
  iddetailtemuan: number;
  temuan: string;
  nilai: string;
  isu: string;
  username: string;
  createdAt: string;
}

export interface IkpaRow {
  id: number;
  thang: string;
  kddept: string;
  periode: string;
  username: string;
  nilaiikpa: string | number;
  createdAt: string;
}
