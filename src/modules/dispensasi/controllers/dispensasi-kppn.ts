import { Request, Response } from "express";
import sequelize from "../../../config/sequelize.js";
import sequelizeMonev from "../../../config/sequelizeMonev.js";
import { QueryTypes } from "sequelize";
import Dispensasi from "../../../models/Dispensasi.js";
import Kontrak from "../../../models/Kontrak.js";
import Tup from "../../../models/Tup.js";
import Lampiran from "../../../models/Lampiran.js";
import LampiranKontrak from "../../../models/Lampiran-kontrak.js";
import LampiranTup from "../../../models/Lampiran-tup.js";
import Satker from "../../../models/Carisatker.js";
import Satker2 from "../../../models/Carisatker.js";
import moment from "moment-timezone";
import multer from "multer";
import fs from "fs";
import path from "path";
import type { Server as SocketIOServer } from "socket.io";

// Helper to decode encrypted/base64 query from frontend
function decodeQueryParam(q = ""): string {
  try {
    const decodedUri = decodeURIComponent(q);
    const maybeBase64 = decodedUri.replace(/\s+/g, "");
    return Buffer.from(maybeBase64, "base64").toString("utf8");
  } catch (e) {
    return q;
  }
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const jenis = (req.body as any).jenis;
    let uploadPath = "";
    if (jenis === "01") uploadPath = "./uploads/Setuju_dispen/SPM/BIASA";
    else if (jenis === "03") uploadPath = "./uploads/Setuju_dispen/SPM/RPATA";
    else if (jenis === "02") uploadPath = "./uploads/Setuju_dispen/Kontrak";
    else if (jenis === "04") uploadPath = "./uploads/Setuju_dispen/TUP";
    else return cb(new Error("Jenis file tidak valid"), "");

    try {
      if (!fs.existsSync(uploadPath)) {
        fs.mkdirSync(uploadPath, { recursive: true });
      }
      cb(null, uploadPath);
    } catch (err: any) {
      cb(err, "");
    }
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${file.fieldname}-${Date.now()}${ext}`);
  },
});

const upload = multer({ storage });

// Helper to pick the right database connection based on the query content
const getSequelize = (query: string) => {
  if (query.includes("laporan_2023") || query.includes("dbref")) {
    return sequelizeMonev;
  }
  return sequelize;
};

export const tayangDispensasi = async (req: Request, res: Response) => {
  const requestStartTime = Date.now();
  const queryTimeoutMs = 30000; // 30 second timeout

  try {
    // Check for decoded query from route handler (custom property)
    let decryptedData = (req as any).decodedQuery as string;
    let limit = (req as any).queryLimit as number;
    let page = (req as any).queryPage as number;

    // Fallback to query params if not set by route handler (for /tayang-dispensasi route)
    if (!decryptedData) {
      const queryParams = req.query.queryParams as string;
      limit = parseInt((req.query.limit as string) || "15", 10);
      page = parseInt((req.query.page as string) || "0", 10);

      console.log(`[Dispensasi] Using query.queryParams: ${queryParams?.substring(0, 80)}...`);

      if (queryParams) {
        // Try to decode if it looks like base64
        try {
          const decoded = decodeQueryParam(queryParams);
          if (decoded && /SELECT|FROM/i.test(decoded)) {
            decryptedData = decoded;
            console.log(`[Dispensasi] Decoded from base64 via query params`);
          }
        } catch (e) {
          console.error(`[Dispensasi] Decode error:`, e);
        }
      }
    } else {
      console.log(
        `[Dispensasi] Using decodedQuery from route: ${decryptedData.substring(0, 80)}...`,
      );
    }

    const offset = page * limit;

    // Clean up quotes if needed (but be careful not to remove important SQL quotes)
    // Only remove wrapping quotes if they exist at both ends
    if (
      (decryptedData.startsWith('"') && decryptedData.endsWith('"')) ||
      (decryptedData.startsWith("'") && decryptedData.endsWith("'"))
    ) {
      decryptedData = decryptedData.substring(1, decryptedData.length - 1);
    }

    if (!decryptedData || decryptedData.length === 0) {
      console.error("[Dispensasi] Empty query after processing");
      return res.status(400).json({ error: "Empty query" });
    }

    console.log(
      `[Dispensasi] Query Page: ${page}, Limit: ${limit}, Length: ${decryptedData.length}`,
    );

    // Add request metadata logging
    console.log(
      `[Dispensasi Query] Page: ${page}, Limit: ${limit}, Query length: ${decryptedData.length}`,
    );

    // Debug: Check database connection and available schemas
    // Debug: Check database connection and available schemas
    // Performance optimization: Commented out heavy debug queries
    /*
    try {
      const [dbInfo] = (await sequelize.query(
        "SELECT current_database() as db, current_schema() as schema, version()",
        { type: QueryTypes.SELECT },
      )) as any[];
      console.error(`[Dispensasi DEBUG] Main DB: ${dbInfo.db}, Schema: ${dbInfo.schema}`);

      const schemas = (await sequelize.query(
        "SELECT schema_name FROM information_schema.schemata ORDER BY schema_name",
        { type: QueryTypes.SELECT },
      )) as any[];
      console.error(
        `[Dispensasi DEBUG] Main DB Schemas:`,
        schemas.map((s: any) => s.schema_name).join(", "),
      );

      // Check if tables exist in laporan_2023 in Main DB
      const tables = (await sequelize.query(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'laporan_2023' LIMIT 10",
        { type: QueryTypes.SELECT },
      )) as any[];
      console.error(
        `[Dispensasi DEBUG] Tables in laporan_2023 (Main DB):`,
        tables.map((t: any) => t.table_name).join(", "),
      );

      // Also check Monev DB if Main DB doesn't have the schema
      if (!schemas.some((s: any) => s.schema_name === "laporan_2023")) {
        console.error(`[Dispensasi DEBUG] laporan_2023 NOT FOUND in Main DB. Checking Monev DB...`);
        try {
          const [monevDbInfo] = (await sequelizeMonev.query(
            "SELECT current_database() as db, current_schema() as schema",
            { type: QueryTypes.SELECT },
          )) as any[];
          console.error(
            `[Dispensasi DEBUG] Monev DB: ${monevDbInfo.db}, Schema: ${monevDbInfo.schema}`,
          );

          const monevSchemas = (await sequelizeMonev.query(
            "SELECT schema_name FROM information_schema.schemata ORDER BY schema_name",
            { type: QueryTypes.SELECT },
          )) as any[];
          console.error(
            `[Dispensasi DEBUG] Monev DB Schemas:`,
            monevSchemas.map((s: any) => s.schema_name).join(", "),
          );
        } catch (monevErr: any) {
          console.error(`[Dispensasi DEBUG] Monev DB check failed:`, monevErr.message);
        }
      }
    } catch (dbError: any) {
      console.error(`[Dispensasi DEBUG] DB check failed:`, dbError.message);
    }
    */

    // Decide which sequelize instance to use
    // Based on the presence of 'laporan_2023' or 'dbref', we likely need the Monev database
    let activeSequelize = getSequelize(decryptedData);
    console.error(
      `[Dispensasi DEBUG] Using ${activeSequelize === sequelizeMonev ? "Monev" : "Main"} DB for query.`,
    );

    const resultsQuery = `${decryptedData} LIMIT ${limit} OFFSET ${offset}`;

    // Run queries with timeout handling
    let results: any[] = [];
    let totalCount = 0;

    try {
      // Execute data query with timeout
      const queryResult = (await Promise.race([
        activeSequelize.query(resultsQuery, { type: QueryTypes.SELECT }),
        new Promise<any[]>((_, reject) =>
          setTimeout(() => reject(new Error("Query timeout (data)")), queryTimeoutMs),
        ),
      ])) as any[];
      results = queryResult;
    } catch (error: any) {
      console.error(
        `[Dispensasi] Data query error on ${activeSequelize === sequelizeMonev ? "Monev" : "Main"} DB: ${error.message}`,
      );

      // Fallback: If it failed on Main DB, try Monev DB
      if (
        activeSequelize === sequelize &&
        (error.message.includes("does not exist") || error.message.includes("relation"))
      ) {
        console.error(`[Dispensasi] Retrying query on Monev DB...`);
        try {
          results = (await Promise.race([
            sequelizeMonev.query(resultsQuery, { type: QueryTypes.SELECT }),
            new Promise<any[]>((_, reject) =>
              setTimeout(() => reject(new Error("Query timeout (data retry)")), queryTimeoutMs),
            ),
          ])) as any[];
          activeSequelize = sequelizeMonev; // Update active for count query
          console.error(`[Dispensasi] Retry on Monev DB successful!`);
        } catch (retryError: any) {
          console.error(`[Dispensasi] Retry on Monev DB also failed: ${retryError.message}`);
          results = [];
        }
      } else {
        results = [];
      }
    }

    // Get total count separately
    try {
      const totalCountQuery = `SELECT COUNT(*) AS totalCount FROM (${decryptedData}) AS totalCountSubquery`;
      const totalCountResult = (await Promise.race([
        activeSequelize.query(totalCountQuery, { type: QueryTypes.SELECT }),
        new Promise<any[]>((_, reject) =>
          setTimeout(() => reject(new Error("Query timeout (count)")), queryTimeoutMs),
        ),
      ])) as any[];
      totalCount =
        (totalCountResult as any)[0]?.totalcount || (totalCountResult as any)[0]?.totalCount || 0;
    } catch (error: any) {
      console.error(`[Dispensasi] Count query error: ${error.message}`);
      totalCount = results.length; // Fallback
    }

    const duration = Date.now() - requestStartTime;
    console.log(`[Dispensasi Query] Completed in ${duration}ms, returned ${results.length} rows`);

    // Get client info and emit socket BEFORE sending response
    try {
      const clientIP =
        (req.headers?.["x-forwarded-for"] as string) ||
        req.ip ||
        req.connection?.remoteAddress ||
        "unknown";
      const io = req.app?.get("io") as SocketIOServer | undefined;
      if (io) {
        io.emit(
          "running_querys",
          `dispensasi, IP: ${clientIP} username: ${req.query.user} duration: ${duration}ms rows: ${results.length}`,
        );
      }
    } catch (socketError) {
      // Don't let socket errors crash the response
      console.error("[Dispensasi] Socket emit error:", socketError);
    }

    // Send response last
    return res.json({
      result: results,
      page,
      limit,
      totalPages: Math.ceil(totalCount / limit),
      totalRows: totalCount,
    });
  } catch (error: any) {
    console.error("[Dispensasi] Controller error:", error);

    // Try to emit error socket event
    try {
      const io = req.app?.get("io") as SocketIOServer | undefined;
      if (io) {
        io.emit("error_querys", `tayang dispensasi ${error.message}`);
      }
    } catch (socketError) {
      // Ignore socket errors in error handler
    }

    throw error; // Let error handler middleware handle it
  }
};

export const tayangKontrak = async (req: Request, res: Response) => {
  const queryParams = req.query.queryParams as string;
  const limit = parseInt((req.query.limit as string) || "50", 10);
  const page = parseInt((req.query.page as string) || "0", 10);
  const offset = page * limit;
  const decryptedData = decodeQueryParam(queryParams || "").replace(/"/g, "");

  try {
    const resultsQuery = `${decryptedData}  LIMIT ${limit} OFFSET ${offset}`;
    const totalCountQuery = `SELECT COUNT(*) AS totalCount FROM (${decryptedData}) AS totalCountSubquery`;

    const [results, totalCountResult] = await Promise.all([
      getSequelize(resultsQuery).query(resultsQuery, { type: QueryTypes.SELECT }),
      getSequelize(totalCountQuery).query(totalCountQuery, { type: QueryTypes.SELECT }),
    ]);

    const totalCount =
      (totalCountResult as any)[0]?.totalcount || (totalCountResult as any)[0]?.totalCount || 0;

    res.json({
      result: results,
      page,
      limit,
      totalPages: Math.ceil(totalCount / limit),
      totalRows: totalCount,
    });

    const clientIP =
      (req.headers["x-forwarded-for"] as string) || req.ip || req.connection?.remoteAddress || "";
    const io = req.app.get("io") as SocketIOServer | undefined;
    io?.emit(
      "running_querys",
      `kontrak, IP: ${clientIP} username: ${req.query.user} data : ${JSON.stringify(results).slice(0, 150)}`,
    );
  } catch (error: any) {
    console.error(error);
    const io = req.app.get("io") as SocketIOServer | undefined;
    io?.emit("error_querys", `tayang dispensasi_kontrak ${error}`);
    return res.status(500).json({ error: error?.message || "Server error" });
  }
};

export const tayangTup = async (req: Request, res: Response) => {
  const queryParams = req.query.queryParams as string;
  const limit = parseInt((req.query.limit as string) || "50", 10);
  const page = parseInt((req.query.page as string) || "0", 10);
  const offset = page * limit;
  const decryptedData = decodeQueryParam(queryParams || "").replace(/"/g, "");

  try {
    const resultsQuery = `${decryptedData}  LIMIT ${limit} OFFSET ${offset}`;
    const totalCountQuery = `SELECT COUNT(*) AS totalCount FROM (${decryptedData}) AS totalCountSubquery`;

    const [results, totalCountResult] = await Promise.all([
      getSequelize(resultsQuery).query(resultsQuery, { type: QueryTypes.SELECT }),
      getSequelize(totalCountQuery).query(totalCountQuery, { type: QueryTypes.SELECT }),
    ]);

    const totalCount =
      (totalCountResult as any)[0]?.totalcount || (totalCountResult as any)[0]?.totalCount || 0;

    res.json({
      result: results,
      page,
      limit,
      totalPages: Math.ceil(totalCount / limit),
      totalRows: totalCount,
    });

    const clientIP =
      (req.headers["x-forwarded-for"] as string) || req.ip || req.connection?.remoteAddress || "";
    const io = req.app.get("io") as SocketIOServer | undefined;
    io?.emit(
      "running_querys",
      `tup, IP: ${clientIP} username: ${req.query.user} data : ${JSON.stringify(results).slice(0, 150)}`,
    );
  } catch (error: any) {
    console.error(error);
    const io = req.app.get("io") as SocketIOServer | undefined;
    io?.emit("error_querys", `tayang dispensasi_tup ${error}`);
    return res.status(500).json({ error: error?.message || "Server error" });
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
        alasan,
        alasan2,
        tanggalPersetujuan,
        nomorPersetujuan,
        jenis,
      } = req.body as any;

      const file = req.file as Express.Multer.File;
      const fileSize = file.size;
      const ext = path.extname(file.originalname);
      const fileName = file.filename;
      const allowedType = [".pdf"];

      if (!allowedType.includes(ext.toLowerCase()))
        return res.status(422).json({ error: "Invalid File" });
      if (fileSize > 2 * 1024 * 1024)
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

      const io = req.app.get("io") as SocketIOServer | undefined;
      io?.emit("running_querys", `simpan dispensasi, IP: ${req.ip} username: ${req.query.user}`);

      return res.json({ message: "Data berhasil disimpan" });
    } catch (error: any) {
      console.error("Error Menyimpan Data Dispensasi :", error);
      const io = req.app.get("io") as SocketIOServer | undefined;
      io?.emit("error_querys", `simpan dispensasi ${error}`);
      return res.status(500).json({ error: "Error Menyimpan Data Dispensasi" + error });
    }
  });
};

export const SimpanSPM = async (req: Request, res: Response) => {
  try {
    const { formRows, id, tahun } = req.body as any;

    // Validate required fields
    if (!id || !tahun || isNaN(Number(id))) {
      return res.status(400).json({ error: "ID dan Tahun harus diisi dengan benar" });
    }

    if (!formRows || !Array.isArray(formRows) || formRows.length === 0) {
      return res.status(400).json({ error: "Data SPM tidak boleh kosong" });
    }

    const dataId = await Dispensasi.findOne({ where: { id: Number(id), thang: tahun } });
    if (!dataId) return res.status(400).json({ error: "Data with the given ID not found" });

    const maxIdResult = await Lampiran.max("id");
    let nextId = (maxIdResult as number || 0) + 1;

    for (let i = 0; i < formRows.length; i++) {
      const { nospm, tgspm, nilaispm, nobast, tglbast, status } = formRows[i];

      await Lampiran.create({
        id: nextId++,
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

    const count = await Lampiran.count({ where: { id_dispensasi: String(id) } });
    await Dispensasi.update({ jmlspm: count }, { where: { id } });

    const io = req.app.get("io") as SocketIOServer | undefined;
    io?.emit("running_querys", "simpan spm [sukses]");
    return res.json({ message: "Data saved successfully" });
  } catch (error: any) {
    console.error("Error saving Dispensasi data: ", error);
    const io = req.app.get("io") as SocketIOServer | undefined;
    io?.emit("error_querys", `simpan dispensasi_spm ${error}`);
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

    const io = req.app.get("io") as SocketIOServer | undefined;
    io?.emit("running_querys", "hapus dispensasi spm [sukses]");
    return res.status(200).json({ msg: "SPM Deleted Successfuly" });
  } catch (error: any) {
    console.error(error.message);
    return res.status(500).json({ error: error.message });
  }
};

export const dispspm = async (req: Request, res: Response) => {
  try {
    const query = await Dispensasi.findOne({ where: { id: req.params.id } });
    if (!query) return res.status(404).json({ msg: "Dispensasi SPM Not Found" });

    let baseDir = "./uploads/Setuju_dispen/SPM/BIASA";
    let legacyBaseDir = "G:/Setuju_dispen/SPM/BIASA";
    if (query.getDataValue("rpata") === "TRUE") {
      baseDir = "./uploads/Setuju_dispen/SPM/RPATA";
      legacyBaseDir = "G:/Setuju_dispen/SPM/RPATA";
    }

    const filePath = path.join(baseDir, query.getDataValue("file") || "");
    const legacyFilePath = path.join(legacyBaseDir, query.getDataValue("file") || "");
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    else if (fs.existsSync(legacyFilePath)) fs.unlinkSync(legacyFilePath);

    await Dispensasi.destroy({ where: { id: req.params.id } });
    await Lampiran.destroy({ where: { id_dispensasi: req.params.id } });

    const io = req.app.get("io") as SocketIOServer | undefined;
    io?.emit("running_querys", "hapus dispensasi SPM [status : Berhasil]");
    return res.status(200).json({ msg: "Data dispensasi SPM Deleted Successfully" });
  } catch (error: any) {
    console.error("Error saat menghapus dispensasi:", error.message);
    return res.status(500).json({ msg: "Terjadi kesalahan saat menghapus dispensasi" });
  }
};

export const cariSatker = async (req: Request, res: Response) => {
  const queryParams = req.query.queryParams as string;
  const decryptedData = decodeQueryParam(queryParams || "").replace(/"/g, "");

  try {
    const resultsQuery = `${decryptedData} `;
    const [results] = await Promise.all([
      getSequelize(resultsQuery).query(resultsQuery, { type: QueryTypes.SELECT }),
    ]);
    const io = req.app.get("io") as SocketIOServer | undefined;
    io?.emit("running_querys", "cari satker ...");
    return res.json({ result: results });
  } catch (error: any) {
    console.error(error);
    return res.status(500).json({ error: error?.message || "Server error" });
  }
};

export const SimpanDispensasiKontrak = async (req: Request, res: Response) => {
  // Logic to handle JSON request from modal-rekam.tsx
  if (req.headers["content-type"]?.includes("application/json")) {
    try {
      const {
        tahun,
        tanggalPermohonan,
        nomorPermohonan,
        satker,
        kppn,
        alasan, // Maps to kd_dispensasi/dispen
        tanggalPersetujuan,
        nomorPersetujuan,
        jeniskontrak,
        alasanLainnya, // Maps to uraian/alasan2
      } = req.body;

      const dataDispen = await Kontrak.findOne({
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

      await Kontrak.create({
        thang: tahun,
        kddept: dataSatker.getDataValue("kddept"),
        kdunit: dataSatker.getDataValue("kdunit"),
        kdkppn: dataSatker.getDataValue("kdkppn"),
        kdkanwil: dataSatker2?.getDataValue("kdkanwil"),
        nopermohonan: nomorPermohonan,
        kd_dispensasi: alasan, // mapped
        tgpersetujuan: tanggalPersetujuan
          ? moment(tanggalPersetujuan).tz("Asia/Jakarta").toDate()
          : null,
        tgpermohonan: tanggalPermohonan
          ? moment(tanggalPermohonan).tz("Asia/Jakarta").toDate()
          : null,
        nopersetujuan: nomorPersetujuan,
        uraian: alasanLainnya, // mapped
        kdsatker: satker,
        kdlokasi: dataSatker.getDataValue("kdlokasi"),
        file: null, // No file
      });

      const io = req.app.get("io") as SocketIOServer | undefined;
      io?.emit(
        "running_querys",
        `simpan dispensasi kontrak (json), IP: ${req.ip} username: ${req.query.user}`
      );
      return res.json({ message: "Data berhasil disimpan" });
    } catch (error: any) {
      console.error("Error Menyimpan Data Dispensasi (JSON) :", error);
      return res.status(500).json({ error: "Error Menyimpan Data Dispensasi " + error });
    }
  }

  // Original Multer Logic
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
      } = req.body as any;

      const file = req.file as Express.Multer.File;
      const fileSize = file.size;
      const ext = path.extname(file.originalname);
      const fileName = file.filename;
      const allowedType = [".pdf"];

      if (!allowedType.includes(ext.toLowerCase()))
        return res.status(422).json({ error: "Invalid File" });
      if (fileSize > 2 * 1024 * 1024)
        return res.status(422).json({ error: "Ukuran file melebihi 2MB" });

      const dataDispen = await Kontrak.findOne({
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

      await Kontrak.create({
        thang: tahun,
        kddept: dataSatker.getDataValue("kddept"),
        kdunit: dataSatker.getDataValue("kdunit"),
        kdkppn: dataSatker.getDataValue("kdkppn"),
        kdkanwil: dataSatker2?.getDataValue("kdkanwil"),
        nopermohonan: nomorPermohonan,
        kd_dispensasi: dispen,
        tgpersetujuan: tanggalPersetujuan
          ? moment(tanggalPersetujuan).tz("Asia/Jakarta").toDate()
          : null,
        tgpermohonan: tanggalPermohonan
          ? moment(tanggalPermohonan).tz("Asia/Jakarta").toDate()
          : null,
        nopersetujuan: nomorPersetujuan,
        uraian: alasan2,
        kdsatker: satker,
        kdlokasi: dataSatker.getDataValue("kdlokasi"),
        file: fileName,
      });

      const io = req.app.get("io") as SocketIOServer | undefined;
      io?.emit("running_querys", `simpan dispensasi, IP: ${req.ip} username: ${req.query.user}`);
      return res.json({ message: "Data berhasil disimpan" });
    } catch (error: any) {
      console.error("Error Menyimpan Data Dispensasi :", error);
      const io = req.app.get("io") as SocketIOServer | undefined;
      io?.emit("error_querys", `simpan dispensasi_kontrak ${error}`);
      return res.status(500).json({ error: "Error Menyimpan Data Dispensasi" + error });
    }
  });
};

export const SimpanLampiranKontrak = async (req: Request, res: Response) => {
  try {
    const { formRows, id, tahun } = req.body as any;
    const dataId = await Kontrak.findOne({ where: { id: id, thang: tahun } });
    if (!dataId) return res.status(400).json({ error: "Data ID kontrak not found" });

    const maxIdResult = await LampiranKontrak.max("id");
    let nextId = (maxIdResult as number || 0) + 1;

    for (let i = 0; i < formRows.length; i++) {
      const { nokontrak, tgkontrak, nilaikontrak, status } = formRows[i];

      await LampiranKontrak.create({
        id: nextId++,
        thang: tahun,
        id_dispensasi: id,
        nokontrak,
        cara_upload: "manual",
        tgkontrak: tgkontrak ? moment(tgkontrak).tz("Asia/Jakarta").toDate() : null,
        nilkontrak: nilaikontrak,
        status,
        kdsatker: dataId.getDataValue("kdsatker"),
        tgpermohonan: dataId.getDataValue("tgpermohonan")
          ? moment(dataId.getDataValue("tgpermohonan")).tz("Asia/Jakarta").toDate()
          : null,
        nopermohonan: dataId.getDataValue("nopermohonan"),
      });
    }

    const count = await LampiranKontrak.count({ where: { id_dispensasi: String(id) } });
    await Kontrak.update({ jmlkontrak: count }, { where: { id } });

    const io = req.app.get("io") as SocketIOServer | undefined;
    io?.emit("running_querys", "lampiran kontrak [status:berhasil]");
    return res.json({ message: "Data Kontrak saved successfully" });
  } catch (error: any) {
    console.error("Error saving Dispensasi data: ", error);
    return res.status(500).json({ error: "Error saving Dispensasi data" });
  }
};

export const hapuskontrak = async (req: Request, res: Response) => {
  try {
    const q = await LampiranKontrak.findOne({ where: { id: req.params.id } });
    if (!q) return res.status(404).json({ msg: "Kontrak Not Found" });

    await LampiranKontrak.destroy({ where: { id: req.params.id } });
    const count = await LampiranKontrak.count({
      where: { id_dispensasi: req.params.id_dispensasi },
    });
    await Kontrak.update({ jmlkontrak: count }, { where: { id: req.params.id_dispensasi } });

    const io = req.app.get("io") as SocketIOServer | undefined;
    io?.emit("running_querys", "hapus kontrak");
    return res.status(200).json({ msg: "Kontrak Deleted Successfuly" });
  } catch (error: any) {
    console.error(error.message);
    return res.status(500).json({ error: error.message });
  }
};

export const dispkontrak = async (req: Request, res: Response) => {
  try {
    const query = await Kontrak.findOne({ where: { id: req.params.id } });
    if (!query) return res.status(404).json({ msg: "Dispensasi Kontrak Not Found" });

    const filePath = path.resolve(
      "uploads",
      "Setuju_dispen",
      "Kontrak",
      query.getDataValue("file") || "",
    );
    const legacyFilePath = path.resolve(
      "G:/Setuju_dispen/Kontrak",
      query.getDataValue("file") || "",
    );
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    else if (fs.existsSync(legacyFilePath)) fs.unlinkSync(legacyFilePath);

    await Kontrak.destroy({ where: { id: req.params.id } });
    await LampiranKontrak.destroy({ where: { id_dispensasi: req.params.id } });

    const io = req.app.get("io") as SocketIOServer | undefined;
    io?.emit("running_querys", "hapus dispensasi Kontrak [status : Berhasil]");
    return res.status(200).json({ msg: "Data dispensasi Kontrak Deleted Successfully" });
  } catch (error: any) {
    console.error("Error saat menghapus dispensasi:", error.message);
    return res.status(500).json({ msg: "Terjadi kesalahan saat menghapus dispensasi" });
  }
};

export const SimpanDispensasiTup = (req: Request, res: Response) => {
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
        username,
        kdkanwil,
      } = req.body as any;

      const file = req.file as Express.Multer.File;
      const fileSize = file.size;
      const ext = path.extname(file.originalname);
      const fileName = file.filename;
      const allowedType = [".pdf"];

      if (!allowedType.includes(ext.toLowerCase()))
        return res.status(422).json({ error: "Invalid File" });
      if (fileSize > 2 * 1024 * 1024)
        return res.status(422).json({ error: "Ukuran file melebihi 2MB" });

      const dataDispen = await Tup.findOne({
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

      await Tup.create({
        thang: tahun,
        kddept: dataSatker.getDataValue("kddept"),
        kdunit: dataSatker.getDataValue("kdunit"),
        kdkppn: dataSatker.getDataValue("kdkppn"),
        kdkanwil: dataSatker2?.getDataValue("kdkanwil"),
        nopermohonan: nomorPermohonan,
        kd_dispensasi: dispen,
        tgpersetujuan: tanggalPersetujuan
          ? moment(tanggalPersetujuan).tz("Asia/Jakarta").toDate()
          : null,
        tgpermohonan: tanggalPermohonan
          ? moment(tanggalPermohonan).tz("Asia/Jakarta").toDate()
          : null,
        nopersetujuan: nomorPersetujuan,
        uraian: alasan2,
        kdsatker: satker,
        kdlokasi: dataSatker.getDataValue("kdlokasi"),
        file: fileName,
        username: username,
        kdkanwil_upload: kdkanwil,
      });

      const io = req.app.get("io") as SocketIOServer | undefined;
      io?.emit("running_querys", `simpan dispensasi, IP: ${req.ip} username: ${req.query.user}`);

      return res.json({ message: "Data berhasil disimpan" });
    } catch (error: any) {
      console.error("Error Menyimpan Data Dispensasi :", error);
      const io = req.app.get("io") as SocketIOServer | undefined;
      io?.emit("error_querys", `simpan dispensasi_tup ${error}`);
      return res.status(500).json({ error: "Error Menyimpan Data Dispensasi" + error });
    }
  });
};

export const SimpanLampiranTup = async (req: Request, res: Response) => {
  try {
    const { formRows, id, tahun } = req.body as any;
    const dataId = await Tup.findOne({ where: { id: id, thang: tahun } });
    if (!dataId) return res.status(400).json({ error: "Data ID TUP not found" });

    const maxIdResult = await LampiranTup.max("id");
    let nextId = (maxIdResult as number || 0) + 1;

    for (let i = 0; i < formRows.length; i++) {
      const { notup, tgtup, nilaitup, status } = formRows[i];

      await LampiranTup.create({
        id: nextId++,
        thang: tahun,
        id_dispensasi: id,
        notup,
        cara_upload: "manual",
        tgtup: tgtup ? moment(tgtup).tz("Asia/Jakarta").toDate() : null,
        niltup: nilaitup,
        status,
        kdsatker: dataId.getDataValue("kdsatker"),
        tgpermohonan: dataId.getDataValue("tgpermohonan")
          ? moment(dataId.getDataValue("tgpermohonan")).tz("Asia/Jakarta").toDate()
          : null,
        nopermohonan: dataId.getDataValue("nopermohonan"),
      });
    }

    const count = await LampiranTup.count({ where: { id_dispensasi: String(id) } });
    await Tup.update({ jmltup: count }, { where: { id } });

    const io = req.app.get("io") as SocketIOServer | undefined;
    io?.emit("running_querys", "lampiran tup [status:berhasil]");
    return res.json({ message: "Data TUP saved successfully" });
  } catch (error: any) {
    console.error("Error saving Dispensasi data: ", error);
    return res.status(500).json({ error: "Error saving Dispensasi data" });
  }
};

export const hapustup = async (req: Request, res: Response) => {
  try {
    const query = await LampiranTup.findOne({ where: { id: req.params.id } });
    if (!query) return res.status(404).json({ msg: "TUP Not Found" });

    await LampiranTup.destroy({ where: { id: req.params.id } });
    const count = await LampiranTup.count({ where: { id_dispensasi: req.params.id_dispensasi } });
    await Tup.update({ jmltup: count }, { where: { id: req.params.id_dispensasi } });

    const io = req.app.get("io") as SocketIOServer | undefined;
    io?.emit("running_querys", "hapus tup");
    return res.status(200).json({ msg: "TUP Deleted Successfuly" });
  } catch (error: any) {
    console.error(error.message);
    return res.status(500).json({ error: error.message });
  }
};

export const disptup = async (req: Request, res: Response) => {
  try {
    const query = await Tup.findOne({ where: { id: req.params.id } });
    if (!query) return res.status(404).json({ msg: "Dispensasi TUP Not Found" });

    const filePath = path.resolve(
      "uploads",
      "Setuju_dispen",
      "TUP",
      query.getDataValue("file") || "",
    );
    const legacyFilePath = path.resolve(
      "G:/Setuju_dispen/TUP",
      query.getDataValue("file") || "",
    );
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    else if (fs.existsSync(legacyFilePath)) fs.unlinkSync(legacyFilePath);

    await Tup.destroy({ where: { id: req.params.id } });
    await LampiranTup.destroy({ where: { id_dispensasi: req.params.id } });

    const io = req.app.get("io") as SocketIOServer | undefined;
    io?.emit("running_querys", "hapus dispensasi TUP [status : Berhasil]");
    return res.status(200).json({ msg: "Data dispensasi TUP Deleted Successfully" });
  } catch (error: any) {
    console.error("Error saat menghapus dispensasi:", error.message);
    return res.status(500).json({ msg: "Terjadi kesalahan saat menghapus dispensasi" });
  }
};

export const SimpanUploadSPM = async (req: Request, res: Response) => {
  try {
    console.log("[SimpanUploadSPM] Received req.body:", JSON.stringify(req.body, null, 2));
    const { data, formData } = req.body as any;
    
    const maxIdResult = await Lampiran.max("id");
    let nextId = (maxIdResult as number || 0) + 1;

    for (const item of data) {
      await Lampiran.create({
        id: nextId++,
        thang: formData[0].thang,
        kdsatker: formData[0].kdsatker,
        tgpermohonan: formData[0].tgpermohonan,
        nopermohonan: formData[0].nopermohonan,
        id_dispensasi: String(formData[0].id),
        tgspm: item.tgspm,
        nospm: item.nospm,
        nilspm: item.nilai_spm,
        tgbast: item.tgbast,
        nobast: item.nobast,
        status: "Setuju",
        cara_upload: "auto",
      });
    }

    const count = await Lampiran.count({ where: { id_dispensasi: String(formData[0].id) } });
    await Dispensasi.update({ jmlspm: count }, { where: { id: formData[0].id } });

    const io = req.app.get("io") as SocketIOServer | undefined;
    io?.emit("running_querys", "lampiran kontrak [status:berhasil]");
    return res.json({ message: "Data Kontrak saved successfully" });
  } catch (error: any) {
    console.error("Error saving Dispensasi data: ", error);
    return res.status(500).json({ error: "Error saving Dispensasi data" });
  }
};

export const SimpanUploadKontrak = async (req: Request, res: Response) => {
  try {
    const { data, formData } = req.body as any;

    const maxIdResult = await LampiranKontrak.max("id");
    let nextId = (maxIdResult as number || 0) + 1;

    for (const item of data) {
      await LampiranKontrak.create({
        id: nextId++,
        thang: formData[0].thang,
        kdsatker: formData[0].kdsatker,
        tgpermohonan: formData[0].tgpermohonan,
        nopermohonan: formData[0].nopermohonan,
        id_dispensasi: String(formData[0].id),
        tgkontrak: item.tgkontrak,
        nilkontrak: item.nilkontrak,
        nokontrak: item.nokontrak,
        status: "Setuju",
        cara_upload: "auto",
      });
    }

    const count = await LampiranKontrak.count({ where: { id_dispensasi: String(formData[0].id) } });
    await Kontrak.update({ jmlkontrak: count }, { where: { id: formData[0].id } });

    const io = req.app.get("io") as SocketIOServer | undefined;
    io?.emit("running_querys", "lampiran kontrak [status:berhasil]");
    return res.json({ message: "Data Kontrak saved successfully" });
  } catch (error: any) {
    console.error("Error saving Dispensasi data: ", error);
    return res.status(500).json({ error: "Error saving Dispensasi data" });
  }
};

export const SimpanUploadTup = async (req: Request, res: Response) => {
  try {
    const { data, formData } = req.body as any;

    const maxIdResult = await LampiranTup.max("id");
    let nextId = (maxIdResult as number || 0) + 1;

    for (const item of data) {
      await LampiranTup.create({
        id: nextId++,
        thang: formData[0].thang,
        kdsatker: formData[0].kdsatker,
        tgpermohonan: formData[0].tgpermohonan,
        nopermohonan: formData[0].nopermohonan,
        id_dispensasi: String(formData[0].id),
        tgtup: item.tgtup,
        niltup: item.niltup,
        notup: item.notup,
        status: "Setuju",
        cara_upload: "auto",
      });
    }

    const count = await LampiranTup.count({ where: { id_dispensasi: String(formData[0].id) } });
    await Tup.update({ jmltup: count }, { where: { id: formData[0].id } });

    const io = req.app.get("io") as SocketIOServer | undefined;
    io?.emit("running_querys", "lampiran TUP [status:berhasil]");
    return res.json({ message: "Data TUP saved successfully" });
  } catch (error: any) {
    console.error("Error saving Dispensasi data: ", error);
    return res.status(500).json({ error: "Error saving Dispensasi data" });
  }
};

export const downloadFileDispen = async (req: Request, res: Response) => {
  try {
    const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const id = parseInt(idParam, 10);
    const dispenData = await Dispensasi.findByPk(id);
    if (!dispenData) return res.status(404).json({ msg: "Data tidak ditemukan" });

    const jenis = dispenData.getDataValue("rpata") === "TRUE" ? "03" : "01";
    let basePath = "";
    let legacyBasePath = "";
    if (jenis === "01") {
      basePath = path.join("uploads", "Setuju_dispen", "SPM", "BIASA");
      legacyBasePath = path.resolve("G:/Setuju_dispen/SPM/BIASA");
    } else if (jenis === "03") {
      basePath = path.join("uploads", "Setuju_dispen", "SPM", "RPATA");
      legacyBasePath = path.resolve("G:/Setuju_dispen/SPM/RPATA");
    } else {
      return res.status(400).json({ msg: "Jenis file tidak valid" });
    }

    let filePath = path.join(basePath, dispenData.getDataValue("file") || "");
    if (!fs.existsSync(filePath)) {
      const legacyPath = path.join(legacyBasePath, dispenData.getDataValue("file") || "");
      if (fs.existsSync(legacyPath)) {
        filePath = legacyPath;
      } else {
        return res.status(404).json({ msg: "File tidak ditemukan" });
      }
    }

    const fileName = path.basename(filePath);
    const data = fs.readFileSync(filePath);
    let contentType = "application/pdf";
    const fileExt = path.extname(fileName).toLowerCase();
    if (fileExt === ".pdf") contentType = "application/pdf";

    res.set({
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${fileName}"`,
    });
    res.send(data);
  } catch (error: any) {
    console.error("Error:", error.message);
    return res.status(500).json({ msg: "Terjadi kesalahan" });
  }
};

export const downloadFileDispenKontrak = async (req: Request, res: Response) => {
  try {
    const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const id = parseInt(idParam, 10);
    const dispenKontrakData = await Kontrak.findByPk(id);
    if (!dispenKontrakData) return res.status(404).json({ msg: "Data tidak ditemukan" });

    let filePath = path.resolve(
      "uploads",
      "Setuju_dispen",
      "Kontrak",
      dispenKontrakData.getDataValue("file") || "",
    );
    if (!fs.existsSync(filePath)) {
      const legacyPath = path.resolve(
        "G:/Setuju_dispen/Kontrak",
        dispenKontrakData.getDataValue("file") || "",
      );
      if (fs.existsSync(legacyPath)) {
        filePath = legacyPath;
      } else {
        return res.status(404).json({ msg: "File tidak ditemukan" });
      }
    }

    const fileName = path.basename(filePath);
    const data = fs.readFileSync(filePath);
    let contentType = "application/pdf";
    const fileExt = path.extname(fileName).toLowerCase();
    if (fileExt === ".pdf") contentType = "application/pdf";

    res.set({
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${fileName}"`,
    });
    res.send(data);
  } catch (error: any) {
    console.error("Error:", error.message);
    return res.status(500).json({ msg: "Terjadi kesalahan" });
  }
};

export const downloadFileDispenTup = async (req: Request, res: Response) => {
  try {
    const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const id = parseInt(idParam, 10);
    const dispenTupData = await Tup.findByPk(id);
    if (!dispenTupData) return res.status(404).json({ msg: "Data tidak ditemukan" });

    let filePath = path.resolve(
      "uploads",
      "Setuju_dispen",
      "TUP",
      dispenTupData.getDataValue("file") || "",
    );
    if (!fs.existsSync(filePath)) {
      const legacyPath = path.resolve(
        "G:/Setuju_dispen/TUP",
        dispenTupData.getDataValue("file") || "",
      );
      if (fs.existsSync(legacyPath)) {
        filePath = legacyPath;
      } else {
        return res.status(404).json({ msg: "File tidak ditemukan" });
      }
    }

    const fileName = path.basename(filePath);
    const data = fs.readFileSync(filePath);
    let contentType = "application/pdf";
    const fileExt = path.extname(fileName).toLowerCase();
    if (fileExt === ".pdf") contentType = "application/pdf";

    res.set({
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${fileName}"`,
    });
    res.send(data);
  } catch (error: any) {
    console.error("Error:", error.message);
    return res.status(500).json({ msg: "Terjadi kesalahan" });
  }
};

export const tayangMonitoring = async (req: Request, res: Response) => {
  const queryParams = req.query.queryParams as string;
  const limit = parseInt((req.query.limit as string) || "25", 10);
  const page = parseInt((req.query.page as string) || "0", 10);
  const offset = page * limit;
  const decryptedData = decodeURIComponent(decodeQueryParam(queryParams || "").replace(/"/g, ""));

  try {
    const resultsQuery = `
    SELECT a.kddept, c.nmdept, a.tgpersetujuan, 
           COUNT(a.jmlspm) AS jumlah_spm, SUM(b.nilspm) AS nilai_spm
    FROM laporan_2023.dispensasi_spm a
    LEFT JOIN laporan_2023.dispensasi_spm_lampiran b ON a.id = b.id_dispensasi
    LEFT JOIN dbref.t_dept_2024 c ON a.kddept = c.kddept
    ${decryptedData ? `WHERE ${decryptedData}` : ""}
    GROUP BY a.kddept, a.tgpersetujuan
    ORDER BY a.kddept DESC
    LIMIT :limit OFFSET :offset
`;

    const totalCountQuery = `
    SELECT COUNT(*) AS totalCount, COUNT(a.jmlspm) AS totalSPM, SUM(b.nilspm) AS totalNilaiSPM
    FROM laporan_2023.dispensasi_spm a
    LEFT JOIN laporan_2023.dispensasi_spm_lampiran b ON a.id = b.id_dispensasi
    ${decryptedData ? `WHERE ${decryptedData}` : ""}
`;

    const [results, totalCountResult] = await Promise.all([
      getSequelize(resultsQuery).query(resultsQuery, {
        type: QueryTypes.SELECT,
        replacements: { limit, offset },
      }),
      getSequelize(totalCountQuery).query(totalCountQuery, { type: QueryTypes.SELECT }),
    ]);

    const totalCount = (totalCountResult as any)[0]?.totalCount || 0;
    const totalSPM = (totalCountResult as any)[0]?.totalSPM || 0;
    const totalNilaiSPM = (totalCountResult as any)[0]?.totalNilaiSPM || 0;

    res.json({
      result: results,
      page,
      limit,
      totalPages: Math.ceil(totalCount / limit),
      totalRows: totalCount,
      totalSPM,
      totalNilaiSPM,
    });
  } catch (error: any) {
    console.error(error);
    return res
      .status(500)
      .json({ error: error?.message || "Terjadi kesalahan dalam pengambilan data." });
  }
};

export default {
  tayangDispensasi,
  tayangKontrak,
  tayangTup,
  SimpanDispensasi,
  SimpanSPM,
  hapusspm,
  dispspm,
  cariSatker,
  SimpanDispensasiKontrak,
  SimpanLampiranKontrak,
  hapuskontrak,
  dispkontrak,
  SimpanDispensasiTup,
  SimpanLampiranTup,
  hapustup,
  disptup,
  SimpanUploadSPM,
  SimpanUploadKontrak,
  SimpanUploadTup,
  downloadFileDispen,
  downloadFileDispenKontrak,
  downloadFileDispenTup,
  tayangMonitoring,
};
