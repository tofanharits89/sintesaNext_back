import express from "express";
import { authenticate } from "../middleware/auth.js";
import {
  initWhatsAppClient,
  getWhatsAppStatus,
  getLastQr,
  sendBufferAsMedia,
} from "../services/business/external/whatsappService.js";
import sequelize from "../config/sequelize.js";
import { SecureQueryService } from "../services/security/SecureQueryService.js";
import XLSX from "xlsx";
import { ValidationError, NotFoundError, StandardError } from "../utils/standardErrors.js";

const router = express.Router();

// Ensure WhatsApp client starts (async initialization with error handling)
initWhatsAppClient().catch((err) => {
  console.error("[WhatsApp Routes] Failed to initialize WhatsApp client:", err);
});

// Protect all WhatsApp routes
router.use(authenticate);

// Status
router.get("/status", async (req: any, res: any) => {
  return res.json({ success: true, data: getWhatsAppStatus() });
});

// QR (optional, for UI to show QR when not authenticated)
router.get("/qr", async (req: any, res: any) => {
  const qr = getLastQr();
  if (!qr) throw new NotFoundError("No QR available");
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

// Secure query execution with comprehensive validation
async function executeSecureQuery(rawSql: string, maxRows = 50000, userId?: string) {
  try {
    return await SecureQueryService.executeSecureQuery(sequelize, rawSql, {
      limit: maxRows,
      timeout: 30000, // 30 seconds
    });
  } catch (error) {
    // Log security-relevant errors
    console.error("Secure query execution failed:", {
      query: rawSql.substring(0, 100) + "...", // Log only first 100 chars
      error: error instanceof Error ? error.message : "Unknown error",
      userId,
      timestamp: new Date().toISOString(),
    });
    throw error;
  }
}

// Send result of an encrypted SQL as CSV or Excel to a phone via WhatsApp
router.post("/send", async (req: any, res: any) => {
  try {
    const { encryptedQuery, fileType = "csv", phone, reportParams, caption } = req.body || {};

    // Input validation
    if (!encryptedQuery) {
      throw new ValidationError("encryptedQuery is required", "encryptedQuery");
    }
    if (!phone) {
      throw new ValidationError("phone is required", "phone");
    }

    // Decrypt and validate query
    let rawSql: string;
    try {
      const decoded = Buffer.from(String(encryptedQuery), "base64").toString("utf8");
      rawSql = decodeURIComponent(decoded);
    } catch {
      throw new ValidationError("Invalid encryptedQuery format", "encryptedQuery");
    }

    // Additional input validation
    if (!rawSql || rawSql.trim().length === 0) {
      throw new ValidationError("Query cannot be empty", "rawSql");
    }

    if (rawSql.length > 10000) {
      // Reasonable limit for query length
      throw new ValidationError("Query too long", "rawSql");
    }

    // Execute query with secure validation
    const { data, columns, rowCount } = await executeSecureQuery(
      rawSql,
      50000,
      (req as any).user?.id,
    );

    // Validate results
    if (!data || !Array.isArray(data)) {
      throw new StandardError(
        "Invalid query result format",
        "INVALID_RESULT_FORMAT",
        "internal",
        500,
      );
    }

    // Build buffer based on fileType
    let buffer: Buffer, mime: string, filename: string;
    if (fileType === "csv") {
      const csv = toCsv(data, columns);
      if (csv.length === 0) {
        throw new ValidationError("No data to export", "data");
      }
      buffer = Buffer.from(csv, "utf8");
      mime = "text/csv";
      filename = `inquiry_${reportParams?.tipeLaporan || "data"}_${reportParams?.tahun || ""}_${Date.now()}.csv`;
    } else if (fileType === "excel") {
      const wb = XLSX.utils.book_new();
      const aoa = [columns, ...data.map((row) => columns.map((c) => row[c] || ""))];
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      XLSX.utils.book_append_sheet(wb, ws, "Inquiry Data");
      const xlsxBuffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
      buffer = Buffer.from(xlsxBuffer);
      mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      filename = `inquiry_${reportParams?.tipeLaporan || "data"}_${reportParams?.tahun || ""}_${Date.now()}.xlsx`;
    } else {
      throw new ValidationError("Unsupported fileType. Use 'csv' or 'excel'", "fileType");
    }

    // Validate buffer size
    if (buffer.length > 50 * 1024 * 1024) {
      // 50MB limit
      throw new ValidationError("Result too large to send via WhatsApp", "data");
    }

    const capText =
      caption ||
      `Inquiry Data Belanja (${reportParams?.tahun || ""} • ${reportParams?.tipeLaporan || ""})`;

    // Log the operation for audit
    console.log("WhatsApp query export initiated:", {
      userId: (req as any).user?.id,
      phone: phone.replace(/[\s-]/g, "").slice(-4), // Log last 4 digits only
      rowCount,
      fileType,
      timestamp: new Date().toISOString(),
    });

    const sendResult = await sendBufferAsMedia({
      phone,
      buffer,
      mimetype: mime,
      filename,
      caption: capText,
    });

    return res.json({
      success: true,
      data: {
        ...sendResult,
        rowCount,
        columns: columns.length,
        filename,
      },
    });
  } catch (err: any) {
    // Log error with security context
    console.error("WhatsApp send failed:", {
      error: err.message,
      userId: (req as any).user?.id,
      timestamp: new Date().toISOString(),
    });

    // Don't expose internal error details to client
    if (err.message.includes("validation failed") || err.message.includes("not allowed")) {
      throw new ValidationError("Invalid query");
    }

    throw new StandardError("Failed to process request", "PROCESSING_ERROR", "internal", 500);
  }
});

// Add a validation endpoint for dry-run query checking
router.post("/validate", async (req: any, res: any) => {
  try {
    const { encryptedQuery } = req.body || {};

    if (!encryptedQuery) {
      throw new ValidationError("encryptedQuery is required", "encryptedQuery");
    }

    // Decrypt query
    let rawSql: string;
    try {
      const decoded = Buffer.from(String(encryptedQuery), "base64").toString("utf8");
      rawSql = decodeURIComponent(decoded);
    } catch {
      throw new ValidationError("Invalid encryptedQuery format", "encryptedQuery");
    }

    // Validate without executing
    const validation = SecureQueryService.validateQueryOnly(rawSql);

    return res.json({
      success: true,
      data: {
        isValid: validation.isValid,
        error: validation.error,
        warnings: validation.warnings || [],
      },
    });
  } catch (err: any) {
    throw new StandardError("Validation failed", "VALIDATION_ERROR", "validation", 500);
  }
});

export default router;
