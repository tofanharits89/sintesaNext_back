import { Request, Response } from "express";
import logger from "../../../config/logger.js";
import {
  executeReferensiQuery,
  simpanMonevKanwil,
  simpanLkKppn,
  type SimpanMonevKanwilBody,
  type SimpanLkKppnBody,
} from "../services/penilaian-iku.services.js";

/**
 * GET /transfer-daerah/iku/referensi/:encryptedQuery
 *
 * Executes a base64-encoded SELECT query passed by the frontend.
 * Used by both MonevKanwil and LkKppn list tables.
 */
export const getReferensiIku = async (req: Request, res: Response): Promise<Response> => {
  try {
    const encryptedQueryParam = req.params.encryptedQuery;
    const encryptedQuery = Array.isArray(encryptedQueryParam)
      ? encryptedQueryParam[0]
      : encryptedQueryParam;
    const username = String((req as any).user?.username || req.query.user || "");

    if (!encryptedQuery) {
      return res.status(400).json({ success: false, message: "encryptedQuery is required" });
    }

    const rows = await executeReferensiQuery(encryptedQuery, username);
    return res.status(200).json({ success: true, result: rows });
  } catch (error: any) {
    if (
      error.message === "Only SELECT queries are permitted" ||
      error.message === "Query contains prohibited keywords" ||
      error.message === "Invalid query encoding"
    ) {
      return res.status(400).json({ success: false, message: error.message });
    }
    logger.error(`getReferensiIku: ${error.message}`, { stack: error.stack });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * POST /transfer-daerah/iku/simpan-monev-kanwil
 *
 * Saves (upserts) Kanwil Monev scoring for Analisa I or II.
 */
export const postSimpanMonevKanwil = async (req: Request, res: Response): Promise<Response> => {
  try {
    const body = req.body as SimpanMonevKanwilBody;
    const user = (req as any).user || {};

    // Enforce username from authenticated token
    body.username = String(user.username || body.username || "");

    const required: (keyof SimpanMonevKanwilBody)[] = [
      "kdkanwil",
      "thang",
      "periode",
      "analisa",
      "ringkasan2",
      "penyusunan2",
      "metode2",
      "kesimpulan2",
      "kualitasdf2",
      "kualitasbos2",
      "kualitasdd2",
    ];
    const missing = required.filter(
      (k) => body[k] === undefined || body[k] === null || body[k] === "",
    );
    if (missing.length > 0) {
      return res
        .status(400)
        .json({ success: false, message: `Missing required fields: ${missing.join(", ")}` });
    }

    if (body.analisa !== "I" && body.analisa !== "II") {
      return res.status(400).json({ success: false, message: 'analisa must be "I" or "II"' });
    }

    await simpanMonevKanwil(body);
    return res.status(200).json({ success: true, message: "Data Berhasil Disimpan" });
  } catch (error: any) {
    logger.error(`postSimpanMonevKanwil: ${error.message}`, { stack: error.stack });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * POST /transfer-daerah/iku/simpan-lk-kppn
 *
 * Saves (upserts) KPPN LK scoring.
 */
export const postSimpanLkKppn = async (req: Request, res: Response): Promise<Response> => {
  try {
    const body = req.body as SimpanLkKppnBody;
    const user = (req as any).user || {};

    // Enforce username from authenticated token
    body.username = String(user.username || body.username || "");

    // For KPPN role: enforce kdkppn from token to prevent privilege escalation
    const userRole = String(user.role || "").toLowerCase();
    if ((userRole === "kppn" || userRole === "3") && user.kdkppn) {
      body.kdkppn = String(user.kdkppn);
    }

    const required: (keyof SimpanLkKppnBody)[] = ["kdkppn", "thang", "periode"];
    const missing = required.filter((k) => !body[k]);
    if (missing.length > 0) {
      return res
        .status(400)
        .json({ success: false, message: `Missing required fields: ${missing.join(", ")}` });
    }

    await simpanLkKppn(body);
    return res.status(200).json({ success: true, message: "Data Berhasil Disimpan" });
  } catch (error: any) {
    logger.error(`postSimpanLkKppn: ${error.message}`, { stack: error.stack });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};
