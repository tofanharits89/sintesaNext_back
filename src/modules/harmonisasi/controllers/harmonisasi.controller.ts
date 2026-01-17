import { Request, Response } from "express";
import Harmonisasi from "../../../models/Harmonisasi.js";
import { getSocketInstance } from "../../../socket/index.js";
// import MenuUsage from "../../../models/MenuUsage.js"; // Commented out until logging is properly implemented
import sequelizeMonev from "../../../config/sequelizeMonev.js";
import { Op, QueryTypes } from "sequelize";

// TODO: Implement decryptData function
// Placeholder for decryptData - implementing Base64 decode to match frontend placeholder
const decryptData = (data: string): string => {
  try {
    return Buffer.from(data, "base64").toString("utf-8");
  } catch (e) {
    console.error("Error decrypting data:", e);
    return data;
  }
};

import {
  SimpanHarmonRequest,
  SimpanUpayaRequest,
  HarmonisasiQueryRequest,
  PaginatedResponse,
} from "../types/harmonisasi.type.js";

export const simpanUpayaHarmonisasi = async (
  req: Request<{}, {}, SimpanUpayaRequest>,
  res: Response,
): Promise<void> => {
  const { thang, semester, kdkanwil, upaya } = req.body;

  try {
    // Try to fetch nmkanwil
    let nmkanwil = "";
    try {
      const kanwilRef = await sequelizeMonev.query(
        `SELECT nmkanwil FROM dbref.t_kanwil WHERE kdkanwil = :kdkanwil LIMIT 1`,
        {
          replacements: { kdkanwil },
          type: QueryTypes.SELECT,
        },
      );
      if (kanwilRef && kanwilRef.length > 0) {
        nmkanwil = (kanwilRef[0] as any).nmkanwil;
      }
    } catch (e) {
      console.warn("Could not fetch nmkanwil", e);
    }

    await sequelizeMonev.query(
      `INSERT INTO laporan_2023.upaya_harmonisasi (thang, semester, kdkanwil, nmkanwil, upaya, tgl_rekam) 
       VALUES (:thang, :semester, :kdkanwil, :nmkanwil, :upaya, NOW())`,
      {
        replacements: { thang, semester, kdkanwil, nmkanwil, upaya },
        type: QueryTypes.INSERT,
      },
    );

    res.json({ msg: "Data Upaya Berhasil Disimpan" });

    const ioServer = getSocketInstance();
    if (ioServer) {
      ioServer.emit("running_querys", "simpan upaya harmonisasi [status:berhasil]");
    }
  } catch (error: any) {
    console.error("Error in simpanUpayaHarmonisasi:", error);
    res.status(500).json({ error: error.message || "Internal server error" });
  }
};

export const viewUpayaHarmonisasi = async (
  req: Request<{}, {}, {}, HarmonisasiQueryRequest>,
  res: Response<PaginatedResponse<any>>,
): Promise<void> => {
  const queryParams = req.query.queryParams;
  const limit = parseInt(req.query.limit || "5");
  const page = parseInt(req.query.page || "0");
  const offset = page * limit;

  if (!queryParams) {
    res.status(400).json({ error: "queryParams is required" } as any);
    return;
  }

  const decryptedData = decryptData(queryParams).replace(/"/g, "");

  try {
    const resultsQuery = `${decryptedData} LIMIT ${limit} OFFSET ${offset}`;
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

    res.json({
      result: results as any[],
      page: page,
      limit: limit,
      totalPages: Math.ceil(totalCount / limit),
      totalRows: totalCount,
    });
  } catch (error: any) {
    console.error("Error in viewUpayaHarmonisasi:", error);
    res.status(500).json({
      error: error.original?.sqlMessage || error.message || "Database query error",
    } as any);
  }
};

export const simpanHarmon = async (
  req: Request<{}, {}, SimpanHarmonRequest>,
  res: Response,
): Promise<void> => {
  const { id, selectedClustersStr, jenis, keterangan } = req.body;

  try {
    // Dynamic field update based on jenis
    const updateData: Record<string, string> = {};
    updateData[`c${jenis}`] = selectedClustersStr;
    updateData[`ket${jenis}`] = keterangan;

    await Harmonisasi.update(updateData, {
      where: { id: id },
    });

    res.json({ msg: "Data Insert Berhasil" });

    const ioServer = getSocketInstance();
    if (ioServer) {
      ioServer.emit("running_querys", "simpan harmonisasi [status:berhasil]");
    }
  } catch (error) {
    console.error("Error in simpanHarmon:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

export const harmonisasi2 = async (
  req: Request<{}, {}, {}, HarmonisasiQueryRequest>,
  res: Response<PaginatedResponse<any>>,
): Promise<void> => {
  const queryParams = req.query.queryParams;
  const limit = parseInt(req.query.limit || "5");
  const page = parseInt(req.query.page || "0");
  const offset = page * limit;

  if (!queryParams) {
    res.status(400).json({ error: "queryParams is required" } as any);
    return;
  }

  const decryptedData = decodeURIComponent(decryptData(queryParams).replace(/"/g, ""));

  try {
    const resultsQuery = `${decryptedData} LIMIT ${limit} OFFSET ${offset}`;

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

    res.json({
      result: results as any[],
      page: page,
      limit: limit,
      totalPages: Math.ceil(totalCount / limit),
      totalRows: totalCount,
    });

    // Log menu usage
    const clientIP =
      (req.headers["x-forwarded-for"] as string) || req.connection.remoteAddress || "";
    const username = req.query.user;

    // TODO: Implement proper menu usage logging
    // MenuUsage expects user_id as UUID, but we have username
    // Need to either:
    // 1. Find user by username first, or
    // 2. Create a separate Log_menu model, or
    // 3. Modify MenuUsage to accept username
    /*
    if (username) {
      await MenuUsage.create({
        user_id: username, // Assuming username is UUID, adjust if needed
        menu: "HARMONISASI",
        ip_address: clientIP,
      });
    }
    */

    const ioServer = getSocketInstance();
    if (ioServer) {
      ioServer.emit("running_querys", "tayang harmonisasi [status:berhasil]");
    }
  } catch (error: any) {
    console.error("Error in harmonisasi2:", error);
    res.status(500).json({
      error: error.original?.sqlMessage || error.message || "Database query error",
    } as any);
  }
};

export const HarmonisasiQuery = async (
  req: Request<{}, {}, {}, HarmonisasiQueryRequest>,
  res: Response<PaginatedResponse<any>>,
): Promise<void> => {
  const queryParams = req.query.queryParams;
  const limit = parseInt(req.query.limit || "50");
  const page = parseInt(req.query.page || "0");
  const offset = page * limit;

  if (!queryParams) {
    res.status(400).json({ error: "queryParams is required" } as any);
    return;
  }

  const decryptedData = decryptData(queryParams).replace(/"/g, "");

  try {
    const resultsQuery = `${decryptedData} LIMIT ${limit} OFFSET ${offset}`;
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

    res.json({
      result: results as any[],
      page: page,
      limit: limit,
      totalPages: Math.ceil(totalCount / limit),
      totalRows: totalCount,
    });

    // Log menu usage
    const clientIP =
      (req.headers["x-forwarded-for"] as string) || req.connection.remoteAddress || "";
    const username = req.query.user;

    // TODO: Implement proper menu usage logging
    // MenuUsage expects user_id as UUID, but we have username
    // Need to either:
    // 1. Find user by username first, or
    // 2. Create a separate Log_menu model, or
    // 3. Modify MenuUsage to accept username
    /*
    if (username) {
      await MenuUsage.create({
        user_id: username, // Assuming username is UUID, adjust if needed
        menu: "HARMONISASI",
        ip_address: clientIP,
      });
    }
    */
  } catch (error: any) {
    console.error("Error in HarmonisasiQuery:", error);
    res.status(500).json({
      error: error.original?.sqlMessage || error.message || "Database query error",
    } as any);
  }
};
