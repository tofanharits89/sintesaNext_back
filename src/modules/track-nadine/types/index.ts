/**
 * Minimal shared types for track-nadine module
 * Keep these minimal to avoid dependency churn; expand as controllers evolve
 */
export interface NadineNota {
  Pengirim?: string | null;
  Perihal?: string | null;
  TglNd?: string | null;
  TglNd2?: string | null;
  NoNd?: string | null;
  TanggalKirim?: string | null;
  tujuanDispo?: string[];
}

export interface NadineItem {
  ID?: string;
  updatedAt?: string | null;
  NotaNadine?: NadineNota | null;
  tujuanDispo?: string[];
}

export interface DispoChild {
  Id?: number;
  UnitPenerima?: any;
  UserPenerima?: any;
}

export interface DispoResponse<T = any> {
  Data: T;
}

export interface TokenRow {
  token: string;
  expiry: string | Date | null;
}

export interface AmplopItem {
  UnitPengirim?: {
    IdOrganisasi?: number;
    KodeOrganisasi?: string;
    Eselon?: number;
    KodeIndukorganisasi?: string;
    Id?: number;
  };
  Id?: number;
}

export type { DisposisiDetail, NadineApiResponse } from "./custom-types.ts"; // optional file for future expansions
