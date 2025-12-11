import axios from "axios";
import type { Server as SocketIOServer } from "socket.io";

export async function getRole(token: string, io?: SocketIOServer): Promise<void> {
  if (io)
    io.emit("syncStatus", {
      message: "mambaca role...fetching https://service.kemenkeu.go.id/nadine-web/Auth/UpdateRole",
    });
  try {
    const gantiRole = `https://service.kemenkeu.go.id/nadine-web/Auth/UpdateRole`;
    const payloadRole = {
      UserId: "96060",
      RoleId: "2",
      RoleName: "Sekretaris",
      UnitIdOrganisasi: "12254",
      UnitName: "Direktorat Pelaksanaan Anggaran",
      KodeOrganisasi: "350705",
      StatusJabatan: "Definitif",
      ActiveUnit: true,
    };

    const response = await axios.patch(gantiRole, payloadRole, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (io) io.emit("syncStatus", { message: "update role berhasil" });
    if (io) io.emit("syncStatus", { message: "Token Valid" });

    if (!response?.data || (Array.isArray(response.data) && response.data.length === 0)) {
      if (io) io.emit("syncStatus", { message: "Data tidak ditemukan dalam respons API Nadine" });
      throw new Error("Tidak ada data yang ditemukan.");
    }
  } catch (error: any) {
    console.error("Error saat memproses getRole:", error);
    if (io) io.emit("syncStatus", { message: "Terjadi kesalahan saat memproses data." });
  }
}
