import axios from "axios";
import type { Server as SocketIOServer } from "socket.io";

// Type interfaces for API responses (partial)
interface ApiChild {
  Id?: number;
  UserPenerima?: any;
  UnitPenerima?: any;
}
interface ApiDataResponse<T = any> {
  Data: T;
}
interface AmplopItem {
  UnitPengirim?: {
    IdOrganisasi?: number;
    KodeOrganisasi?: string;
    Eselon?: number;
    KodeIndukorganisasi?: string;
    Id?: number;
  };
  Id?: number;
}

/**
 * Fetch joined disposisi chain for given nota ID
 */
export async function notaDetail(
  id: string,
  io: SocketIOServer,
  token: string,
): Promise<any[] | undefined> {
  try {
    const ADDITIONAL_API_URL = `https://service.kemenkeu.go.id/nadine-web/gateway/grid/AmplopNaskah/GetTindakLanjutNd/${id}?offset=0&limit=10`;
    io.emit("syncStatus", {
      message: `fetching\n ${ADDITIONAL_API_URL}`,
    });

    const response = await axios.get<ApiDataResponse<AmplopItem[]>>(ADDITIONAL_API_URL, {
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    });

    const data = response.data.Data || [];
    io.emit("syncStatus", { message: `fetching\n  ${ADDITIONAL_API_URL}` });

    const filteredData = data.filter((item) => {
      const unit = item.UnitPengirim;
      return (
        unit &&
        unit.IdOrganisasi === 12254 &&
        unit.KodeOrganisasi === "350705" &&
        unit.Eselon === 2 &&
        unit.KodeIndukorganisasi === "3507"
      );
    });

    const results: any[] = [];
    for (const item of filteredData) {
      const { UnitPengirim, Id } = item as AmplopItem;
      const SECOND_API_URL = `https://service.kemenkeu.go.id/nadine-web/gateway/grid/Disposisi/ChildFromDisposisi/${Id}/${id}`;
      io.emit("syncStatus", { message: `fetching api 2\n ${SECOND_API_URL}` });
      try {
        const secondResponse = await axios.get<ApiDataResponse<{ Id: number }[]>>(SECOND_API_URL, {
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        });

        const IdKedua = (secondResponse.data.Data || []).map((child) => ({ Id: child.Id }));
        io.emit("syncStatus", { message: `fetching api 2\n ${SECOND_API_URL} ` });

        const combinedResults: any[] = [];
        for (const child of IdKedua) {
          const childId = child.Id;
          const THIRD_API_URL = `https://service.kemenkeu.go.id/nadine-web/gateway/grid/Disposisi/Child/${childId}/${id}`;
          try {
            io.emit("syncStatus", { message: `fetching api 3\n ${THIRD_API_URL}` });
            const thirdResponse = await axios.get<ApiDataResponse<ApiChild[]>>(THIRD_API_URL, {
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            });

            const unitPenerimaKetiga = (thirdResponse.data.Data || []).map((c) => ({
              UnitPenerima: c.UnitPenerima,
              Id: c.Id,
            }));
            io.emit("syncStatus", { message: `fetching api 3\n ${THIRD_API_URL} ` });

            const fourthResults: any[] = [];
            for (const unit of unitPenerimaKetiga) {
              const fourthApiUrl = `https://service.kemenkeu.go.id/nadine-web/gateway/grid/Disposisi/Child/${unit.Id}/${id}`;
              try {
                const fourthResponse = await axios.get<ApiDataResponse<ApiChild[]>>(fourthApiUrl, {
                  headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                });

                const unitPenerimaKeempat = (fourthResponse.data.Data || []).map((c) => ({
                  UserPenerima: c.UserPenerima,
                }));
                fourthResults.push(...unitPenerimaKeempat);
              } catch (fourthError: any) {
                console.error(
                  `Gagal memanggil API keempat untuk Id: ${unit.Id}`,
                  fourthError.message,
                );
                io.emit("syncStatus", {
                  message: `Gagal memanggil API keempat untuk Id: ${unit.Id} - ${fourthError.message}`,
                });
              }
            }

            combinedResults.push({ dispoEs4: unitPenerimaKetiga, dispoStaf: fourthResults });
            io.emit("syncStatus", { message: `joinned response...` });
            io.emit("syncStatus", { message: `response dari nadine berhasil diambil...` });
          } catch (thirdError: any) {
            console.error(`Gagal memanggil API ketiga untuk Id: ${childId}`, thirdError.message);
            io.emit("syncStatus", {
              message: `Gagal memanggil API ketiga untuk Id: ${childId} - ${thirdError.message}`,
            });
          }
        }

        results.push({ dataDisposisi: combinedResults });
      } catch (err: any) {
        console.error(
          `Gagal memanggil API kedua untuk UnitPengirim.Id: ${UnitPengirim?.Id}, Id: ${Id}`,
          err.message,
        );
        io.emit("syncStatus", {
          message: `Gagal memanggil API kedua untuk UnitPengirim.Id: ${UnitPengirim?.Id}, Id: ${Id} - ${err.message}`,
        });
      }
    }

    return results;
  } catch (error: any) {
    console.error("Error dalam pemrosesan respons API:", error.message);
    io.emit("syncStatus", { message: "Error dalam pemrosesan respons API: " + error.message });
  }
}
