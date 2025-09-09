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

// Ensure WhatsApp client starts
initWhatsAppClient();

// Protect all WhatsApp routes
router.use(authenticate);

// Status
router.get("/status", async (req: any, res: any) => {
  return res.json({ success: true, data: getWhatsAppStatus() });
});

// QR (optional, for UI to show QR when not authenticated)
router.get("/qr", async (req: any, res: any) => {
  const qr = getLastQr();
  if (!qr) return res.status(404).json({ success: false, error: "No QR available" });
  return res.json({ success: true, data: { qr } });
});

// Helper: basic CSV builder
function toCsv(data: any[], columns: string[]) {
  if (!data || !data.length) return "";
  const header = columns.join(",");
  const esc = (v: any) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  };
  const body = data.map((row) => columns.map((c) => esc(row[c])).join(","));
  return [header, ...body].join("\n");
}

// Very light SQL validation to only allow SELECT
function validateQuery(query: string) {
  const s = (query || "").toLowerCase().trim();
  if (!s.startsWith("select"))
    return { isValid: false, error: "Only SELECT queries are allowed" } as const;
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
  for (const k of blocked)
    if (padded.includes(k))
      return { isValid: false, error: "Query contains disallowed keywords" } as const;
  return { isValid: true } as const;
}

// Execute query with a server-side LIMIT cap
async function runWithCap(rawSql: string, cap = 50000) {
  const validation = validateQuery(rawSql);
  if (!validation.isValid) {
    const err: any = new Error(validation.error);
    err.statusCode = 400;
    throw err;
  }
  const finalSql = /\blimit\b/i.test(rawSql) ? rawSql : `${rawSql} LIMIT ${cap}`;
  const [rows] = await (sequelize as any).query(finalSql, { raw: true });
  const data: any[] = Array.isArray(rows) ? rows : [];
  const columns: string[] = data.length ? Object.keys(data[0]) : [];
  return { data, columns };
}

// Send result of an encrypted SQL as CSV or Excel to a phone via WhatsApp
router.post("/send", async (req: any, res: any) => {
  try {
    const { encryptedQuery, fileType = "csv", phone, reportParams, caption } = req.body || {};
    if (!encryptedQuery)
      return res.status(400).json({ success: false, error: "encryptedQuery is required" });
    if (!phone) return res.status(400).json({ success: false, error: "phone is required" });

    // Decrypt query (base64 + decodeURIComponent)
    let rawSql: string;
    try {
      const decoded = Buffer.from(String(encryptedQuery), "base64").toString("utf8");
      rawSql = decodeURIComponent(decoded);
    } catch {
      return res.status(400).json({ success: false, error: "Invalid encryptedQuery" });
    }

    // Execute query (server-side cap)
    const { data, columns } = await runWithCap(rawSql, 50000);

    // Build buffer based on fileType
    let buffer: Buffer, mime: string, filename: string;
    if (fileType === "csv") {
      const csv = toCsv(data, columns);
      buffer = Buffer.from(csv, "utf8");
      mime = "text/csv";
      filename = `inquiry_${reportParams?.tipeLaporan || "data"}_${reportParams?.tahun || ""}_${Date.now()}.csv`;
    } else if (fileType === "excel") {
      const wb = XLSX.utils.book_new();
      const aoa = [columns, ...data.map((row) => columns.map((c) => row[c]))];
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      XLSX.utils.book_append_sheet(wb, ws, "Inquiry Data");
      const xlsxBuffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
      buffer = Buffer.from(xlsxBuffer);
      mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      filename = `inquiry_${reportParams?.tipeLaporan || "data"}_${reportParams?.tahun || ""}_${Date.now()}.xlsx`;
    } else {
      return res.status(400).json({ success: false, error: "Unsupported fileType" });
    }

    const capText =
      caption ||
      `Inquiry Data Belanja (${reportParams?.tahun || ""} • ${reportParams?.tipeLaporan || ""})`;
    const sendResult = await sendBufferAsMedia({
      phone,
      buffer,
      mimetype: mime,
      filename,
      caption: capText,
    });
    return res.json({ success: true, data: sendResult });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message || "Server error" });
  }
});

export default router;
