// Optional custom additional types for the track-nadine module.
// Keep lightweight and extend as the module grows.

export type DisposisiDetail = {
  dispoEs4?: Array<{ UnitPenerima?: any; Id?: number }>;
  dispoStaf?: Array<{ UserPenerima?: any }>;
};

export type NadineApiResponse<T = any> = {
  totalData?: number;
  token?: string;
  result?: T[];
};

export {}; // enforce module scope
