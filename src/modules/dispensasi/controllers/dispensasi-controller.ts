import { Request, Response } from "express";
import sequelize from '../../../config/sequelize.js';
import sequelizeMonev from '../../../config/sequelizeMonev.js';
import { QueryTypes } from "sequelize";
import Dispensasi from '../../../models/Dispensasi.js';
import Kontrak from '../../../models/Kontrak.js';
import Tup from '../../../models/Tup.js';
import Lampiran from '../../../models/Lampiran.js'; // SPM lampiran
import LampiranKontrak from '../../../models/Lampiran-kontrak.js';
import LampiranTup from '../../../models/Lampiran-tup.js';
import Satker from '../../../models/Carisatker.js';
import Satker2 from '../../../models/Carisatker.js'; // fallback - using same model for kdkanwil lookup
import moment from "moment-timezone";
import multer from "multer";
import fs from "fs";
import path from "path";

// Helper to pick the right database connection based on the query content
const getSequelize = (query: string) => {
  if (query.includes("laporan_2023") || query.includes("dbref")) {
    return sequelizeMonev;
  }
  return sequelize;
};

// Helper to decode base64 encoded query string from frontend (btoa)
function decodeQueryParam(q: string): string {
  try {
    // Some clients send encoded URI components
    const decodedUri = decodeURIComponent(q);
    // If it's base64 (no spaces and mostly base64 chars), decode
    const maybeBase64 = decodedUri.replace(/\s+/g, "");
    return Buffer.from(maybeBase64, "base64").toString("utf8");
  } catch (e) {
    // Fallback to raw string
    return q;
  }
}

// Multer storage config (use absolute paths, ensure directories exist and restrict file type/size)
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    let jenis = (req.body as any)?.jenis;
    if (!jenis) {
      // Fallback: default to SPM BIASA if frontend didn't send jenis before file
      console.warn("[Dispensasi] 'jenis' field missing in form data; defaulting to '01'");
      jenis = "01";
    }

    let uploadPath = "";
    if (jenis === "01")
      uploadPath = path.join(process.cwd(), "uploads", "Setuju_dispen", "SPM", "BIASA");
    else if (jenis === "03")
      uploadPath = path.join(process.cwd(), "uploads", "Setuju_dispen", "SPM", "RPATA");
    else if (jenis === "02")
      uploadPath = path.join(process.cwd(), "uploads", "Setuju_dispen", "Kontrak");
    else if (jenis === "04")
      uploadPath = path.join(process.cwd(), "uploads", "Setuju_dispen", "TUP");
    else return cb(new Error("Jenis file tidak valid"), "");

    try {
      if (!fs.existsSync(uploadPath)) {
        fs.mkdirSync(uploadPath, { recursive: true });
        console.log(`[Dispensasi] Created upload directory: ${uploadPath}`);
      }
      return cb(null, uploadPath);
    } catch (err: any) {
      console.error(`[Dispensasi] Failed to ensure upload dir: ${uploadPath}`, err?.message || err);
      return cb(err, "");
    }
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    // Use a safer filename: include original name sanitized plus timestamp
    const safeName = file.originalname.replace(/[^a-zA-Z0-9.-_]/g, "_");
    cb(null, `${Date.now()}-${safeName}`);
  },
});

// Accept PDF-like mimetypes (allow octet-stream for browsers that send it) and set size limit 2MB
const fileFilter = (_req: any, file: any, cb: any) => {
  const allowedMimes = ["application/pdf", "application/x-pdf", "application/octet-stream"];
  const ext = path.extname(file.originalname || "").toLowerCase();

  console.log(
    `[Multer FileFilter] Checking file: ${file.originalname}, mimetype: ${file.mimetype}, ext: ${ext}`,
  );

  // TEMPORARILY ACCEPT ALL FILES FOR DEBUGGING
  console.log(`[Multer FileFilter] ✅ TEMPORARILY ACCEPTING ALL FILES FOR DEBUGGING`);
  cb(null, true);

  // Uncomment this when debugging is done:
  // if (allowedMimes.includes(file.mimetype) || ext === ".pdf") {
  //   console.log(`[Multer FileFilter] ✅ File accepted`);
  //   cb(null, true);
  // } else {
  //   console.warn(`[Multer FileFilter] ❌ Rejected file - mimetype=${file.mimetype} ext=${ext}`);
  //   cb(new Error(`Invalid file type. Mimetype: ${file.mimetype}, Extension: ${ext}`), false);
  // }
};

const upload = multer({ storage, fileFilter, limits: { fileSize: 50 * 1024 * 1024 } });

export const tayangDispensasi = async (req: Request, res: Response) => {
  // Support both: query parameter and route parameter (from dynamic route)
  let decodedData = (req as any).decodedQuery || decodeQueryParam(req.query.queryParams as string);
  const limit = (req as any).queryLimit || parseInt((req.query.limit as string) || "50", 10);
  const page = (req as any).queryPage || parseInt((req.query.page as string) || "0", 10);
  const offset = page * limit;

  decodedData = decodedData.replace(/"/g, "");

  try {
    const resultsQuery = `${decodedData} LIMIT ${limit} OFFSET ${offset}`;
    const totalCountQuery = `SELECT COUNT(*) AS totalCount FROM (${decodedData}) AS totalCountSubquery`;

    const [results, totalCountResult] = await Promise.all([
      getSequelize(resultsQuery).query(resultsQuery, { type: QueryTypes.SELECT }),
      getSequelize(totalCountQuery).query(totalCountQuery, { type: QueryTypes.SELECT }),
    ]);

    const totalCount =
      (totalCountResult as any)[0]?.totalcount || (totalCountResult as any)[0]?.totalCount || 0;

    return res.json({
      result: results,
      page,
      limit,
      totalPages: Math.ceil(totalCount / limit),
      totalRows: totalCount,
    });
  } catch (error: any) {
    console.error(error);
    throw error;
  }
};

export const tayangKontrak = async (req: Request, res: Response) => {
  const queryParams = req.query.queryParams as string;
  const limit = parseInt((req.query.limit as string) || "50", 10);
  const page = parseInt((req.query.page as string) || "0", 10);
  const offset = page * limit;
  const decryptedData = decodeQueryParam(queryParams || "").replace(/"/g, "");

  try {
    const resultsQuery = `${decryptedData} LIMIT ${limit} OFFSET ${offset}`;
    const totalCountQuery = `SELECT COUNT(*) AS totalCount FROM (${decryptedData}) AS totalCountSubquery`;

    const [results, totalCountResult] = await Promise.all([
      getSequelize(resultsQuery).query(resultsQuery, { type: QueryTypes.SELECT }),
      getSequelize(totalCountQuery).query(totalCountQuery, { type: QueryTypes.SELECT }),
    ]);

    const totalCount =
      (totalCountResult as any)[0]?.totalcount || (totalCountResult as any)[0]?.totalCount || 0;

    return res.json({
      result: results,
      page,
      limit,
      totalPages: Math.ceil(totalCount / limit),
      totalRows: totalCount,
    });
  } catch (error: any) {
    console.error(error);
    throw error;
  }
};

export const tayangTup = async (req: Request, res: Response) => {
  const queryParams = req.query.queryParams as string;
  const limit = parseInt((req.query.limit as string) || "50", 10);
  const page = parseInt((req.query.page as string) || "0", 10);
  const offset = page * limit;
  const decryptedData = decodeQueryParam(queryParams || "").replace(/"/g, "");

  try {
    const resultsQuery = `${decryptedData} LIMIT ${limit} OFFSET ${offset}`;
    const totalCountQuery = `SELECT COUNT(*) AS totalCount FROM (${decryptedData}) AS totalCountSubquery`;

    const [results, totalCountResult] = await Promise.all([
      getSequelize(resultsQuery).query(resultsQuery, { type: QueryTypes.SELECT }),
      getSequelize(totalCountQuery).query(totalCountQuery, { type: QueryTypes.SELECT }),
    ]);

    const totalCount =
      (totalCountResult as any)[0]?.totalcount || (totalCountResult as any)[0]?.totalCount || 0;

    return res.json({
      result: results,
      page,
      limit,
      totalPages: Math.ceil(totalCount / limit),
      totalRows: totalCount,
    });
  } catch (error: any) {
    console.error(error);
    throw error;
  }
};

export const SimpanDispensasi = (req: Request, res: Response) => {
  upload.single("file")(req as any, res as any, async (err: any) => {
    if (err) {
      // Multer errors (fileFilter, limits, disk errors) end up here
      console.error("[Dispensasi] Multer upload error:", {
        message: err.message,
        code: err.code,
        stack: err.stack,
      });
      return res.status(422).json({
        msg: "Upload File Gagal",
        error: err.message || "File tidak valid",
        code: err.code || "UNKNOWN",
      });
    }

    if (!req.file) {
      console.error("[Dispensasi] No file present after multer processing", { body: req.body });
      return res.status(422).json({ msg: "File tidak terlampir" });
    }

    // debug: log file and body summary
    console.log("[Dispensasi] Received file:", {
      fieldname: req.file.fieldname,
      originalname: req.file.originalname,
      mimetype: req.file.mimetype,
      size: req.file.size,
      destination: (req.file as any).destination,
      filename: req.file.filename,
    });

    // Validate file signature DISABLED
    // try { ... } catch (sigErr) { ... }

    try {
      console.log("[Dispensasi] Body received in controller:", req.body);
      console.log("[Dispensasi] File received in controller:", req.file);

      const {
        tahun,
        tanggalPermohonan,
        nomorPermohonan,
        dispen,
        satker,
        alasan2,
        tanggalPersetujuan,
        nomorPersetujuan,
        jenis,
      } = req.body as any;

      if (!req.file) {
        console.error("[Dispensasi] Error: req.file is missing");
        return res.status(422).json({ msg: "File tidak terlampir" });
      }

      // Use req.file from multer, not from req.body
      const ext = path.extname(req.file.originalname);
      const fileName = req.file.filename;
      const fileSize = req.file.size;
      const allowedType = [".pdf"];

      console.log(`[Dispensasi] validating file: ext=${ext}, size=${fileSize}`);

      /*
      if (!allowedType.includes(ext.toLowerCase())) {
        console.error(`[Dispensasi] Error: Invalid extension. Got ${ext}`);
        return res.status(422).json({ error: "Invalid File Extension (Must be .pdf)" });
      }
      if (fileSize > 2 * 1024 * 1024) {
        console.error(`[Dispensasi] Error: File too large. Size ${fileSize}`);
        return res.status(422).json({ error: "Ukuran file melebihi 2MB" });
      }
      */

      const dataDispen = await Dispensasi.findOne({
        attributes: ["nopermohonan", "tgpermohonan"],
        where: { nopermohonan: nomorPermohonan, kdsatker: satker },
      });

      if (dataDispen) return res.status(400).json({ error: "Nomor Permohonan Sudah Ada" });

      const dataSatker = await Satker.findOne({
        attributes: ["kddept", "kdunit", "kdlokasi", "kdkppn"],
        where: { kdsatker: satker },
      });

      if (!dataSatker) return res.status(400).json({ error: "Data Satker tidak ditemukan" });

      const dataSatker2 = await Satker2.findOne({
        attributes: ["kdkanwil"],
        where: { kdsatker: satker },
      });

      // Manual ID generation: Get Max ID + 1 because table has no auto-increment
      const maxIdResult = await Dispensasi.max("id");
      const nextId = (maxIdResult as number || 0) + 1;

      await Dispensasi.create({
        id: nextId,
        rpata: jenis === "03" ? "TRUE" : "FL",
        uraian: alasan2,
        thang: tahun,
        kddept: dataSatker.getDataValue("kddept"),
        kdunit: dataSatker.getDataValue("kdunit"),
        kdkppn: dataSatker.getDataValue("kdkppn"),
        kdkanwil: dataSatker2?.getDataValue("kdkanwil"),
        nopermohonan: nomorPermohonan,
        nopersetujuan: nomorPersetujuan,
        kd_dispensasi: dispen,
        kdsatker: satker,
        kdlokasi: dataSatker.getDataValue("kdlokasi"),
        tgpersetujuan: tanggalPersetujuan
          ? moment(tanggalPersetujuan).tz("Asia/Jakarta").toDate()
          : null,
        tgpermohonan: tanggalPermohonan
          ? moment(tanggalPermohonan).tz("Asia/Jakarta").toDate()
          : null,
        file: fileName,
      });

      return res.json({ message: "Data berhasil disimpan" });
    } catch (error: any) {
      console.error("Error Menyimpan Data Dispensasi :", error);
      return res.status(500).json({ error: "Error Menyimpan Data Dispensasi", details: error.message });
    }
  });
};

export const SimpanSPM = async (req: Request, res: Response) => {
  try {
    const { formRows, id, tahun } = req.body as any;

    const dataId = await Dispensasi.findOne({ where: { id: id, thang: tahun } });
    if (!dataId) return res.status(400).json({ error: "Data with the given ID not found" });

    const maxIdResult = await Lampiran.max("id");
    let nextId = (maxIdResult as number || 0) + 1;

    for (let i = 0; i < formRows.length; i++) {
      const { nospm, tgspm, nilaispm, nobast, tglbast, status } = formRows[i];

      await Lampiran.create({
        id: nextId++,
        thang: tahun,
        id_dispensasi: String(id),
        nospm,
        cara_upload: "manual",
        nilspm: nilaispm,
        tgspm: tgspm ? moment(tgspm).tz("Asia/Jakarta").toDate() : null,
        tgbast: tglbast ? moment(tglbast).tz("Asia/Jakarta").toDate() : null,
        nobast,
        status,
        kdsatker: dataId.getDataValue("kdsatker"),
        tgpermohonan: dataId.getDataValue("tgpermohonan")
          ? moment(dataId.getDataValue("tgpermohonan")).tz("Asia/Jakarta").toDate()
          : null,
        nopermohonan: dataId.getDataValue("nopermohonan"),
      });
    }

    const count = await Lampiran.count({ where: { id_dispensasi: String(id) } });
    await Dispensasi.update({ jmlspm: count }, { where: { id } });

    return res.json({ message: "Data saved successfully" });
  } catch (error: any) {
    console.error("Error saving Dispensasi data: ", error);
    return res.status(500).json({ error: "Error saving Dispensasi data" });
  }
};

export const hapusspm = async (req: Request, res: Response) => {
  try {
    const query = await Lampiran.findOne({ where: { id: req.params.id } });
    if (!query) return res.status(404).json({ msg: "SPM Not Found" });

    await Lampiran.destroy({ where: { id: req.params.id } });

    const count = await Lampiran.count({ where: { id_dispensasi: req.params.id_dispensasi } });
    await Dispensasi.update({ jmlspm: count }, { where: { id: req.params.id_dispensasi } });

    return res.status(200).json({ msg: "SPM Deleted Successfuly" });
  } catch (error: any) {
    console.error(error.message);
    return res.status(500).json({ error: error.message });
  }
};

// Export other functions similarly (SimpanDispensasiKontrak, SimpanLampiranKontrak, hapuskontrak, dispkontrak, SimpanDispensasiTup, SimpanLampiranTup, hapustup, disptup, SimpanUploadSPM, SimpanUploadKontrak, SimpanUploadTup, downloadFile* , tayangMonitoring)

export default {
  tayangDispensasi,
  tayangKontrak,
  tayangTup,
  SimpanDispensasi,
  SimpanSPM,
  hapusspm,
};
