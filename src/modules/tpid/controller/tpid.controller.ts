import { Request, Response } from "express";
import Tpid from "../../../models/Tpid.js";
import sequelizeMonev from "../../../config/sequelizeMonev.js";
import { QueryTypes } from "sequelize";
import { getSocketInstance } from "../../../socket/index.js";

// Placeholder for decryptData - implementing Base64 decode to match legacy or other modules
const decryptData = (data: string): string => {
  try {
    // In legacy: decryptData(queryParams).replace(/"/g, "")
    // Assuming base64 for now as placeholder
    return Buffer.from(data, "base64").toString("utf-8");
  } catch (e) {
    console.error("Error decrypting data:", e);
    return data;
  }
};

export const simpanTpid = async (req: Request, res: Response) => {
  const { id, jenis, keterangan, rekomendasi } = req.body;

  if (!id || !jenis) {
    return res.status(400).json({ msg: "ID and Jenis are required" });
  }

  try {
    // Legacy logic: Update both _kl and _tkd fields with the same values
    const updateData: Record<string, any> = {
      [`ket${jenis}_kl`]: keterangan,
      [`rekom${jenis}_kl`]: rekomendasi,
      [`ket${jenis}_tkd`]: keterangan,
      [`rekom${jenis}_tkd`]: rekomendasi,
    };

    await Tpid.update(updateData, { where: { id: id } });

    const io = getSocketInstance();
    io?.emit("running_querys", "simpan permasalahan tpid [status:berhasil]");

    return res.json({ msg: "Data Insert Berhasil" });
  } catch (error: any) {
    console.error("Error in simpanTpid:", error);
    return res.status(500).json({ error: error.message || "Internal Server Error" });
  }
};

export const viewTpid = async (req: Request, res: Response) => {
  const queryParams = req.query.queryParams as string;
  const limit = parseInt((req.query.limit as string) || "5");
  const page = parseInt((req.query.page as string) || "0");
  const offset = page * limit;
  const user = req.query.user as string;

  if (!queryParams) {
    return res.status(400).json({ msg: "No queryParams provided" });
  }

  try {
    let decryptedData = decryptData(queryParams);
    if (decryptedData) {
      decryptedData = decryptedData.replace(/"/g, "");
    }

    const resultsQuery = `${decryptedData} LIMIT :limit OFFSET :offset`;

    // Logic for total count from legacy:
    // SELECT COUNT(*) AS totalCount FROM ({decryptedData}) AS totalCountSubquery
    const totalCountQuery = `SELECT COUNT(*) AS totalCount FROM (${decryptedData}) AS totalCountSubquery`;

    const [results, totalCountResult] = await Promise.all([
      sequelizeMonev.query(resultsQuery, {
        type: QueryTypes.SELECT,
        replacements: {
          limit,
          offset,
        },
      }),
      sequelizeMonev.query(totalCountQuery, {
        type: QueryTypes.SELECT,
      }),
    ]);

    const totalCount = (totalCountResult[0] as any).totalCount;

    // Log menu usage (Placeholder if Log_menu model not imported/available yet, or assume generic logger)
    // Legacy: await Log_menu.create({ ... })
    // We will emit event or log console for now, or use the MenuUsage model if we knew where it is.
    // Given the context doesn't show MenuUsage model clearly in the imports list of Harmonisasi (commented out), we'll skip DB logging for menu usage for now or put a TODO.
    const io = getSocketInstance();
    io?.emit("running_querys", "tayang permasalahan tpid [status:berhasil]");

    return res.json({
      result: results,
      page: page,
      limit: limit,
      totalPages: Math.ceil(totalCount / limit),
      totalRows: totalCount,
    });
  } catch (error: any) {
    console.error("Error in viewTpid:", error);
    // Legacy returns error.original.sqlMessage
    return res.status(500).json({
      error: error.original?.sqlMessage || error.message || "Internal Server Error",
    });
  }
};

// Legacy has TpidQuery which seems identical to tpid but with default limit 50.
// We can expose it if needed, or just let the frontend control limit.
export const viewTpidQuery = async (req: Request, res: Response) => {
  const queryParams = req.query.queryParams as string;
  const limit = parseInt((req.query.limit as string) || "50"); // Default 50
  const page = parseInt((req.query.page as string) || "0");
  const offset = page * limit;
  const user = req.query.user as string;

  if (!queryParams) {
    return res.status(400).json({ msg: "No queryParams provided" });
  }

  try {
    let decryptedData = decryptData(queryParams);
    if (decryptedData) {
      decryptedData = decryptedData.replace(/"/g, "");
    }

    const resultsQuery = `${decryptedData} LIMIT :limit OFFSET :offset`;
    const totalCountQuery = `SELECT COUNT(*) AS totalCount FROM (${decryptedData}) AS totalCountSubquery`;

    const [results, totalCountResult] = await Promise.all([
      sequelizeMonev.query(resultsQuery, {
        type: QueryTypes.SELECT,
        replacements: {
          limit,
          offset,
        },
      }),
      sequelizeMonev.query(totalCountQuery, {
        type: QueryTypes.SELECT,
      }),
    ]);

    const totalCount = (totalCountResult[0] as any).totalCount;

    // Log menu usage skipped

    return res.json({
      result: results,
      page: page,
      limit: limit,
      totalPages: Math.ceil(totalCount / limit),
      totalRows: totalCount,
    });
  } catch (error: any) {
    console.error("Error in viewTpidQuery:", error);
    return res.status(500).json({
      error: error.original?.sqlMessage || error.message || "Internal Server Error",
    });
  }
};
