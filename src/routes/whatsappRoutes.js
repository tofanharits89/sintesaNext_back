import express from "express";
import { authenticate } from "../middleware/auth.js";
import {
  initWhatsAppClient,
  getWhatsAppStatus,
  getLastQr,
  sendBufferAsMedia,
} from "../services/whatsappService.js";
import sequelize from "../config/sequelize.js";
import XLSX from "xlsx";

const router = express.Router();

// Ensure client starts
initWhatsAppClient();

router.get("/status", authenticate, async (req, res) => {
  return res.json({ success: true, data: getWhatsAppStatus() });
});

router.get("/qr", authenticate, async (req, res) => {
  const qr = getLastQr();
  if (!qr)
    return res.status(404).json({ success: false, error: "No QR available" });
  return res.json({ success: true, data: { qr } });
});

// Helper to build CSV from a SQL result (reuse logic from controller)
function toCsv(data, columns) {
  if (!data || !data.length) return "";
  const header = columns.join(",");
  const esc = (v) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  };
  const body = data.map((row) => columns.map((c) => esc(row[c])).join(","));
  return [header, ...body].join("\n");
}

// RBAC helpers copied from inquiryDataController
function getRbacCondition(user) {
  try {
    if (!user || !user.role) return null;
    const role = String(user.role);
    if (
      role === "super_admin" ||
      role === "co_admin" ||
      role === "kantor_pusat"
    ) {
      return null;
    }
    if (role === "kanwil_djpb") {
      const kd = user.kd_kanwil || user.kdkanwil || user.kdKanwil;
      if (!kd) return { error: "Missing kd_kanwil for kanwil user" };
      const safeVal = String(kd).replace(/'/g, "''");
      return { clause: `main.kdkanwil = '${safeVal}'` };
    }
    if (role === "kppn") {
      const kd = user.kd_kppn || user.kdkppn || user.kdKppn;
      if (!kd) return { error: "Missing kd_kppn for kppn user" };
      const safeVal = String(kd).replace(/'/g, "''");
      return { clause: `main.kdkppn = '${safeVal}'` };
    }
    return null;
  } catch (e) {
    return null;
  }
}

function applyRbacToQuery(rawSql, user) {
  const cond = getRbacCondition(user);
  if (!cond) return rawSql;
  if (cond.error) {
    const err = new Error(cond.error);
    err.statusCode = 403;
    throw err;
  }
  const clause = cond.clause;
  if (!clause) return rawSql;
  let sql = String(rawSql).replace(/;+\s*$/g, "");
  const lower = sql.toLowerCase();
  const idxGroup = lower.search(/\bgroup\s+by\b/);
  const idxOrder = lower.search(/\border\s+by\b/);
  const idxLimit = lower.search(/\blimit\b/);
  const idxHaving = lower.search(/\bhaving\b/);
  let insertAt = sql.length;
  const candidates = [idxGroup, idxHaving, idxOrder, idxLimit].filter(
    (i) => i >= 0
  );
  if (candidates.length > 0) insertAt = Math.min(...candidates);
  const idxWhere = lower.search(/\bwhere\b/);
  const hasWhere = idxWhere >= 0 && idxWhere < insertAt;
  const before = sql.slice(0, insertAt).trimEnd();
  const after = sql.slice(insertAt);
  const glue = hasWhere ? ` AND (${clause}) ` : ` WHERE (${clause}) `;
  return `${before}${glue}${after}`;
}

function validateQuery(query) {
  const s = (query || "").toLowerCase().trim();
  if (!s.startsWith("select"))
    return { isValid: false, error: "Only SELECT queries are allowed" };
  const blocked = [
    " drop ",
    " delete ",
    " insert ",
    " update ",
    " alter ",
    " create ",
    " truncate ",
    " into outfile ",
    " load_file ",
    " information_schema ",
    " performance_schema ",
  ];
  const padded = ` ${s} `;
  for (const k of blocked) {
    if (padded.includes(k))
      return { isValid: false, error: "Query contains disallowed keywords" };
  }
  return { isValid: true };
}

async function runWithCapRbac(rawSql, user, cap = 50000) {
  const validation = validateQuery(rawSql);
  if (!validation.isValid) {
    const err = new Error(validation.error);
    err.statusCode = 400;
    throw err;
  }
  const sqlWithRbac = applyRbacToQuery(rawSql, user);
  const finalSql = /\blimit\b/i.test(sqlWithRbac)
    ? sqlWithRbac
    : `${sqlWithRbac} LIMIT ${cap}`;
  const [rows] = await sequelize.query(finalSql, { raw: true });
  const data = Array.isArray(rows) ? rows : [];
  const columns = data.length ? Object.keys(data[0]) : [];
  return { data, columns };
}

// Execute limited raw SQL on server with validation and RBAC
async function runWithCap(rawSql, cap = 50000, user = null) {
  const validation = validateQuery(rawSql);
  if (!validation.isValid) {
    const err = new Error(validation.error);
    err.statusCode = 400;
    throw err;
  }
  const sqlWithRbac = user ? applyRbacToQuery(rawSql, user) : rawSql;
  const finalSql = /\blimit\b/i.test(sqlWithRbac)
    ? sqlWithRbac
    : `${sqlWithRbac} LIMIT ${cap}`;
  const [rows] = await sequelize.query(finalSql, { raw: true });
  const data = Array.isArray(rows) ? rows : [];
  const columns = data.length ? Object.keys(data[0]) : [];
  return { data, columns };
}

router.post("/send", authenticate, async (req, res) => {
  try {
    const {
      encryptedQuery,
      fileType = "csv",
      phone,
      reportParams,
      caption,
    } = req.body || {};
    if (!encryptedQuery)
      return res
        .status(400)
        .json({ success: false, error: "encryptedQuery is required" });
    if (!phone)
      return res
        .status(400)
        .json({ success: false, error: "phone is required" });

    // Decrypt query the same way as controller
    let rawSql;
    try {
      const decoded = Buffer.from(String(encryptedQuery), "base64").toString(
        "utf8"
      );
      rawSql = decodeURIComponent(decoded);
    } catch {
      return res
        .status(400)
        .json({ success: false, error: "Invalid encryptedQuery" });
    }

    // Execute query (server-side cap)
    const { data, columns } = await runWithCap(rawSql, 50000);

    // Build buffer based on fileType
    let buffer, mime, filename;
    if (fileType === "csv") {
      const csv = toCsv(data, columns);
      buffer = Buffer.from(csv, "utf8");
      mime = "text/csv";
      filename = `inquiry_${reportParams?.tipeLaporan || "data"}_${
        reportParams?.tahun || ""
      }_${Date.now()}.csv`;
    } else if (fileType === "excel") {
      // Build real XLSX using xlsx
      const wb = XLSX.utils.book_new();
      const aoa = [columns, ...data.map((row) => columns.map((c) => row[c]))];
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      XLSX.utils.book_append_sheet(wb, ws, "Inquiry Data");
      const xlsxBuffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
      buffer = Buffer.from(xlsxBuffer);
      mime =
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      filename = `inquiry_${reportParams?.tipeLaporan || "data"}_${
        reportParams?.tahun || ""
      }_${Date.now()}.xlsx`;
    } else {
      return res
        .status(400)
        .json({ success: false, error: "Unsupported fileType" });
    }

    const capText =
      caption ||
      `Inquiry Data Belanja (${reportParams?.tahun || ""} • ${
        reportParams?.tipeLaporan || ""
      })`;

    const sendResult = await sendBufferAsMedia({
      phone,
      buffer,
      mimetype: mime,
      filename,
      caption: capText,
    });

    return res.json({ success: true, data: sendResult });
  } catch (err) {
    return res
      .status(500)
      .json({ success: false, error: err.message || "Server error" });
  }
});

export default router;
