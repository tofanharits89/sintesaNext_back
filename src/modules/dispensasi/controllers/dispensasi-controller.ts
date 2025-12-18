import { Request, Response } from "express";
import sequelize from "../../../config/sequelize.js";
import sequelizeMonev from "../../../config/sequelizeMonev.js";
import { QueryTypes } from "sequelize";
import Dispensasi from "../../../models/Dispensasi.js";
import Kontrak from "../../../models/Kontrak.js";
import Tup from "../../../models/Tup.js";
import Lampiran from "../../../models/Lampiran.js"; // SPM lampiran
import LampiranKontrak from "../../../models/Lampiran-kontrak.js";
import LampiranTup from "../../../models/Lampiran-tup.js";
import Satker from "../../../models/Carisatker.js";
import Satker2 from "../../../models/Carisatker.js"; // fallback - using same model for kdkanwil lookup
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

// Multer storage config
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const jenis = req.body.jenis; // expected by frontend
    if (jenis === "01") cb(null, "./public/Setuju_dispen/SPM/BIASA");
    else if (jenis === "03") cb(null, "./public/Setuju_dispen/SPM/RPATA");
    else if (jenis === "02") cb(null, "./public/Setuju_dispen/Kontrak");
    else if (jenis === "04") cb(null, "./public/Setuju_dispen/TUP");
    else cb(new Error("Jenis file tidak valid"), "");
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${file.fieldname}-${Date.now()}${ext}`);
  },
});

const upload = multer({ storage });

export const tayangDispensasi = async (req: Request, res: Response) => {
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
    if (err) return res.status(422).json({ msg: "Invalid File" });
    if (!req.file) return res.status(400).json({ msg: "No File Uploaded" });

    try {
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

      const file = req.file as Express.Multer.File;
      const ext = path.extname(file.originalname);
      const fileName = file.filename;
      const allowedType = [".pdf"];

      if (!allowedType.includes(ext.toLowerCase()))
        return res.status(422).json({ error: "Invalid File" });
      if (file.size > 2 * 1024 * 1024)
        return res.status(422).json({ error: "Ukuran file melebihi 2MB" });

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

      await Dispensasi.create({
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
      return res.status(500).json({ error: "Error Menyimpan Data Dispensasi" });
    }
  });
};

export const SimpanSPM = async (req: Request, res: Response) => {
  try {
    const { formRows, id, tahun } = req.body as any;

    const dataId = await Dispensasi.findOne({ where: { id: id, thang: tahun } });
    if (!dataId) return res.status(400).json({ error: "Data with the given ID not found" });

    for (let i = 0; i < formRows.length; i++) {
      const { nospm, tgspm, nilaispm, nobast, tglbast, status } = formRows[i];

      await Lampiran.create({
        thang: tahun,
        id_dispensasi: id,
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

    const count = await Lampiran.count({ where: { id_dispensasi: id } });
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
