export type MbgRankedItem = {
  name: string;
  value: number;
  percentage: number;
  target?: number | null;
  attainment?: number | null;
  breakdown?: { category: string; value: number }[];
};

export type MbgProvRankingsResult = {
  penerima: MbgRankedItem[];
  sppg: MbgRankedItem[];
  petugas: MbgRankedItem[];
  supplier: MbgRankedItem[];
  kelompok: MbgRankedItem[];
  mitra: MbgRankedItem[];
};
