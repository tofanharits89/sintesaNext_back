import axios from "axios";

interface RiwayatItem {
  UserId?: number;
  Name?: string;
  IdUnorKL?: number;
  RoleId?: number;
  Unit?: string;
  CreatedAt?: string;
  Action?: string;
  NdId?: number;
}

interface UnitPengirimNaskah {
  NamaJabatan?: string;
  NamaPejabat?: string;
  NipPejabat?: string;
  [key: string]: any;
}

interface NadineApiResponse {
  Data?: {
    DataNd?: {
      UnitPengirimNaskah?: UnitPengirimNaskah;
      [key: string]: any;
    };
    Riwayat?: RiwayatItem[];
    [key: string]: any;
  };
  Success?: boolean;
  Message?: string | null;
  [key: string]: any;
}

export interface KonsepDetailResult {
  Penandatangan: {
    NamaJabatan: string;
    NamaPejabat: string;
    NipPejabat: string;
  } | null;
  Konseptor: {
    Name: string;
    Unit: string;
  }[];
}

/**
 * Fetch detail konsep for given nota ID from Nadine gateway (nadine-nanas).
 * Extracts:
 *   - Penandatangan: from Data.DataNd.UnitPengirimNaskah (NamaJabatan, NamaPejabat, NipPejabat)
 *   - Konseptor:     from Data.Riwayat entries with RoleId 4 or 5 (Name, Unit), deduplicated by Name
 */
export async function konsepDetail(id: string, token: string): Promise<KonsepDetailResult> {
  try {
    const API_URL = `https://service.kemenkeu.go.id/nadine-nanas/gateway/grid/konsepnaskah/DetailKonsepByNdId/${id}?tipedata=AmplopDisposisi`;

    const response = await axios.get<NadineApiResponse>(API_URL, {
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "lat": "-6.168346079367115",
        "long": "106.83784375150617",
        "roleId": "5",
        "Origin": "https://satu.kemenkeu.go.id",
        "Referer": "https://satu.kemenkeu.go.id/",
      },
    });

    const data = response.data?.Data;

    // Penandatangan — ambil dari UnitPengirimNaskah
    const unitPengirim = data?.DataNd?.UnitPengirimNaskah;
    const penandatangan: KonsepDetailResult["Penandatangan"] = unitPengirim
      ? {
          NamaJabatan: unitPengirim.NamaJabatan ?? "",
          NamaPejabat: unitPengirim.NamaPejabat ?? "",
          NipPejabat: unitPengirim.NipPejabat ?? "",
        }
      : null;

    // Konseptor — ambil dari Riwayat dengan RoleId 4 atau 5, deduplicated by Name
    const riwayat: RiwayatItem[] = data?.Riwayat ?? [];
    const seenNames = new Set<string>();
    const konseptor: KonsepDetailResult["Konseptor"] = [];

    for (const item of riwayat) {
      if ((item.RoleId === 5 || item.RoleId === 4) && item.Name && !seenNames.has(item.Name)) {
        seenNames.add(item.Name);
        konseptor.push({
          Name: item.Name,
          Unit: item.Unit ?? "",
        });
      }
    }

    return { Penandatangan: penandatangan, Konseptor: konseptor };
  } catch (error: any) {
    console.error("Error fetching konsep detail from Nadine:", error.message);
    throw new Error(
      error.response?.data?.message || error.message || "Failed to fetch konsep detail from Nadine"
    );
  }
}
