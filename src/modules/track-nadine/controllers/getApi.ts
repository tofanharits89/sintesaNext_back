import axios from "axios";
import { sequelizeNadine } from "../../../config/sequelize.js";
import { QueryTypes } from "sequelize";
import moment from "moment";
import type { Server as SocketIOServer } from "socket.io";
import { getDispo } from "./getDisposisi.js";
import { getRole } from "./getRole.js";

moment.locale("id");

const API_URL = `https://service.kemenkeu.go.id/nadine-web/gateway/grid/laporan/disposisikeluar`;
const API_URL_KONSEP = `https://service.kemenkeu.go.id/nadine-web/gateway/grid/mejaku/arsip/konsep`;

async function getToken(): Promise<string> {
  const sql = `SELECT token, expiry FROM tokens WHERE expiry > NOW() LIMIT 1`;
  const rows: any[] = (await sequelizeNadine.query(sql, { type: QueryTypes.SELECT })) as any[];
  let token = rows?.[0]?.token;
  if (!token) {
    console.log("Token tidak ditemukan, melakukan login ulang...");
    await getDispo();
    const rows2: any[] = (await sequelizeNadine.query(sql, { type: QueryTypes.SELECT })) as any[];
    console.log("Setelah getDispo, hasil query:", {
      rowCount: rows2?.length,
      firstRow: rows2?.[0] ? { token: rows2[0].token?.substring(0, 20) + "..." } : null,
    });
    token = rows2?.[0]?.token;
    if (!token) throw new Error("Token baru tidak ditemukan setelah login ulang.");
  }
  return token;
}

async function fetchDataWithToken(url: string, token: string, params: any, io?: SocketIOServer) {
  try {
    await getRole(token, io);
    const response = await axios.get(url, {
      headers: { Authorization: `Bearer ${token}` },
      params,
    });
    if (!response.data || !response.data.Data) {
      if (io) io.emit("syncStatus", { message: "Data tidak ditemukan dalam respons API" });
      throw new Error("Data tidak ditemukan dalam respons API.");
    }
    return response;
  } catch (error) {
    throw error;
  }
}

export async function getApi(payload: any, io?: SocketIOServer) {
  try {
    const token = await getToken();
    const responseData2 = await fetchDataWithToken(API_URL, token, payload, io);
    const responseData = responseData2.data.Data;
    if (io) io.emit("syncStatus", { message: "Token Valid" });
    if (!responseData || !responseData.length) {
      if (io) io.emit("syncStatus", { message: "Data tidak ditemukan dalam respons API Nadine" });
      throw new Error("Tidak ada data yang ditemukan.");
    }

    console.log("DEBUG RAW NADINE DATA SAMPLE:", JSON.stringify(responseData[0], null, 2));

    const filteredData = responseData.filter((item: any) => {
      const perihal = item.DataNd?.Perihal?.toLowerCase() || "";
      const pengirim = item.DataNd?.PengirimND?.Pengirim?.NamaOrganisasi?.toLowerCase() || "";
      return (
        perihal.includes(payload.keyword?.toLowerCase() || "") ||
        pengirim.includes(payload.keyword?.toLowerCase() || "")
      );
    });

    const result = filteredData.map((item: any) => ({
      ID: item.DataNd?.NdId || "null",
      updatedAt: item.UpdatedAt || "null",
      NotaNadine: {
        Pengirim: item.DataNd?.PengirimND?.Pengirim?.NamaOrganisasi || "null",
        Perihal: item.DataNd?.Perihal || "null",
        TglNd: moment(item.DataNd?.TglNd).format("DD MMMM YYYY, HH:mm:ss") || "null",
        TglNd2: item.DataNd?.TglNd || "null",
        NoNd: item.DataNd?.NoNd || "null",
        tujuanDispo: item.UnitTo?.map((unit: any) => unit.NamaOrganisasi) || [],
      },
    }));

    if (io) io.emit("syncStatus", { message: "Data berhasil diambil" });
    return { totalData: result.length, token, result };
  } catch (error: any) {
    if (error.response?.status === 401) {
      if (io)
        io.emit("syncStatus", { message: "Error 401: Token tidak valid, melakukan login ulang." });
      await getDispo();
      return getApi(payload, io);
    } else {
      console.error("Error fetching data:", error.message);
      if (error.response) {
        if (io) io.emit("syncStatus", { message: "Error fetching data:" + error.message });
        console.error("Response dari server:", error.response.data);
      }
      throw error;
    }
  }
}

export async function getApiKonsep(payload: any, io?: SocketIOServer) {
  try {
    const token = await getToken();
    const responseData2 = await fetchDataWithToken(API_URL_KONSEP, token, payload, io);
    const responseData = responseData2.data.Data;
    if (io) io.emit("syncStatus", { message: "Token Valid" });
    if (!responseData || !responseData.length) {
      if (io) io.emit("syncStatus", { message: "Data tidak ditemukan dalam respons API Nadine" });
      throw new Error("Tidak ada data yang ditemukan.");
    }

    const filteredData = responseData.filter((item: any) => {
      const perihal = item.Perihal?.toLowerCase() || "";
      const pengirim = item.Pengirim?.toLowerCase() || "";
      return (
        perihal.includes(payload.keyword?.toLowerCase() || "") ||
        pengirim.includes(payload.keyword?.toLowerCase() || "")
      );
    });

    const result = filteredData.map((item: any) => ({
      ID: item.NdId || "null",
      NotaNadine: {
        Pengirim: item.Pengirim || "null",
        Perihal: item.Perihal || "null",
        TanggalKirim: moment(item.TanggalKirim).format("DD MMMM YYYY, HH:mm:ss") || "null",
        NoNd: item.NoNd || "null",
      },
    }));

    if (io) io.emit("syncStatus", { message: "Data berhasil diambil" });
    return { totalData: result.length, token, result };
  } catch (error: any) {
    if (error.response?.status === 401) {
      if (io)
        io.emit("syncStatus", { message: "Error 401: Token tidak valid, melakukan login ulang." });
      await getDispo();
      return getApiKonsep(payload, io);
    } else {
      console.error("Error fetching data:", error.message);
      if (error.response) {
        if (io) io.emit("syncStatus", { message: "Error fetching data:" + error.message });
        console.error("Response dari server:", error.response.data);
      }
      throw error;
    }
  }
}
