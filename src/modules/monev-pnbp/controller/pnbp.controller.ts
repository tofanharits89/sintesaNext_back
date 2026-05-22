import { Request, Response } from "express";
import { QueryTypes, Op } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";
import Pnbp from "../../../models/Pnbp.js";
import multer from "multer";
import path from "path";
import fs from "fs";
// import Log_menu from "../../../models/Log_menu"; // Model not available yet
// import { ioServer } from "../../../index"; // Socket server not verified

// Utility to decode Base64 (replacing decryptData)
const decodeQuery = (encoded: string): string => {
  try {
    return Buffer.from(encoded, "base64").toString("ascii");
  } catch (e) {
    return "";
  }
};

// Multer Configuration
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadPath = "./uploads/monev_pnbp/";
    if (!fs.existsSync(uploadPath)) {
      fs.mkdirSync(uploadPath, { recursive: true });
    }
    cb(null, uploadPath);
  },
  filename: (req, file, cb) => {
    cb(null, `${file.fieldname}-${Date.now()}${path.extname(file.originalname)}`);
  },
});

export const uploadMiddleware = multer({ storage }).fields([
  { name: "file_surat", maxCount: 1 },
  { name: "laporan", maxCount: 1 },
  { name: "nd_kanwil", maxCount: 1 },
]);

// Controller Methods

export const tayangMonevPnbp = async (req: Request, res: Response) => {
  const queryParams = req.query.query as string; // Changed from queryParams to query based on frontend read earlier
  const limit = parseInt((req.query.limit as string) || "50");
  const page = parseInt((req.query.page as string) || "0");
  const offset = page * limit;
  const user = req.query.user as string;

  if (!queryParams) {
    return res.status(400).json({ error: "Query parameter is required" });
  }

  // Frontend uses btoa, so custom decryption might simply be base64 decode
  // Legacy: const decryptedData = decryptData(queryParams).replace(/"/g, "");
  const decryptedData = decodeQuery(queryParams).replace(/"/g, "");

  try {
    // WARNING: Executing raw SQL from client is dangerous.
    // Keeping logic as requested for porting purposes.
    const resultsQuery = `${decryptedData} LIMIT :limit OFFSET :offset`;
    const totalCountQuery = `SELECT COUNT(*) AS "totalCount" FROM (${decryptedData}) AS totalCountSubquery`;

    const [results, totalCountResult] = await Promise.all([
      sequelizeMonev.query(resultsQuery, {
        type: QueryTypes.SELECT,
        replacements: {
          limit,
          offset,
        },
      }),
      sequelizeMonev.query<any>(totalCountQuery, {
        type: QueryTypes.SELECT,
      }),
    ]);

    const totalCount = totalCountResult[0]?.totalCount || 0;

    // Logging (Commented out as Log_menu is missing)
    /*
    const clientIP = req.headers["x-forwarded-for"] || req.socket.remoteAddress;
    await Log_menu.create({
      ip: clientIP,
      username: user,
      nm_menu: "MONEVPNBP",
    });
    
    // Socket emit (Commented out)
    ioServer.emit(
      "running_querys",
      "monev_pnbp, IP: " + clientIP + " username: " + user
    );
    */

    res.json({
      result: results,
      page: page,
      limit: limit,
      totalPages: Math.ceil(Number(totalCount) / limit),
      totalRows: Number(totalCount),
    });
  } catch (error: any) {
    console.error(error);
    // ioServer.emit("error_querys", "tayang monev pnbp" + error);
    res.status(500).json({
      error: error?.original?.sqlMessage || error.message || "Database Error",
    });
  }
};

export const updateMonevPnbp = (req: Request, res: Response) => {
  uploadMiddleware(req, res, async (err: any) => {
    if (err) return res.status(400).json({ error: err.message });

    const { id, no_surat, tgl_surat, ringkasan } = req.body;

    // Types for req.files need assertion or specific type definition
    const files = req.files as { [fieldname: string]: Express.Multer.File[] };

    const file_surat = files["file_surat"]?.[0]?.filename;
    const laporan = files["laporan"]?.[0]?.filename;
    const tgl_upload_koord = new Date();

    try {
      await Pnbp.update(
        {
          no_surat,
          tgl_surat,
          ringkasan,
          tgl_upload_koord,
          ...(file_surat && { file_surat }), // Only update if file exists
          ...(laporan && { laporan }), // Only update if file exists
        },
        { where: { id } },
      );
      res.json({ msg: "Data berhasil diperbarui" });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
};

export const updateLapPnbp = (req: Request, res: Response) => {
  uploadMiddleware(req, res, async (err: any) => {
    if (err) return res.status(400).json({ error: err.message });

    const { kdkanwil, tahun, triwulan } = req.body;
    const files = req.files as { [fieldname: string]: Express.Multer.File[] };
    const nd_kanwil = files["nd_kanwil"]?.[0]?.filename;
    const tgl_kirim = new Date();

    try {
      const [updated] = await Pnbp.update(
        {
          ...(nd_kanwil && { nd_kanwil }),
          tgl_kirim,
        },
        {
          where: {
            kdkanwil,
            tahun,
            triwulan,
            no_surat: { [Op.ne]: null },
          },
        },
      );

      if (updated) {
        res.json({ msg: "Data berhasil diperbarui" });
      } else {
        res.status(404).json({ error: "Data tidak ditemukan atau tidak memenuhi syarat" });
      }
    } catch (error) {
      res.status(500).json({ error: "Terjadi kesalahan pada server" });
    }
  });
};

export const getLaporan = async (req: Request, res: Response) => {
  try {
    const laporanData = {
      id: 1,
      nama: "Laporan Kinerja",
      file: "laporan.pdf",
    };

    res.json({
      id: laporanData.id,
      nama: laporanData.nama,
      laporan: `${process.env.BACKEND_URL || "http://localhost:5000"}/monev_pnbp/${laporanData.file}`,
    });
  } catch (error) {
    res.status(500).json({ error: "Terjadi kesalahan pada server" });
  }
};

export const getRekamanNotaDinas = async (req: Request, res: Response) => {
  try {
    const rekaman = await Pnbp.findAll();

    const backendUrl = process.env.BACKEND_URL || "http://localhost:5000";

    const rekamanWithUrl = rekaman.map((data: any) => ({
      ...data.dataValues,
      fileUrl: data.nd_kanwil ? `${backendUrl}/monev_pnbp/${data.nd_kanwil}` : null,
    }));

    res.json(rekamanWithUrl);
  } catch (error) {
    console.error("Error mengambil rekaman ND:", error);
    res.status(500).json({ error: "Terjadi kesalahan pada server" });
  }
};

export const getRekaman = async (req: Request, res: Response) => {
  try {
    const result = await sequelizeMonev.query(
      "SELECT DISTINCT kdkanwil, tahun, triwulan FROM laporan_2023.monev_pnbp WHERE nd_kanwil IS NOT NULL",
      { type: QueryTypes.SELECT },
    );

    res.json(result);
  } catch (error) {
    console.error("Error fetching rekaman data:", error);
    res.status(500).json({ error: "Gagal mengambil data rekaman" });
  }
};
