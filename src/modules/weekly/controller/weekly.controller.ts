import type { Request, Response } from "express";
import logger from "../../../config/logger.js";
import { sendSuccess, sendServerError } from "../../../utils/responseHelpers.js";
import { 
  fetchBelanjaNegaraData, 
  fetchPengeluaranPieChart, 
  fetchPengeluaranBkpkTabel,
  fetchPengeluaranFungsiPie,
  fetchPengeluaranFungsiTabel,
  fetchRealisasiKl,
  fetchResumeTkdHeader,
  fetchResumeTkdBody
} from "../services/weekly.services.js";
import type { BelanjaNegaraQueryParams } from "../types/weekly.types.js";

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function validateDate(value: string | undefined, name: string): string | null {
  if (!value) return null;
  if (!DATE_REGEX.test(value)) return `Format ${name} harus YYYY-MM-DD`;
  return null;
}

/**
 * GET /weekly/belanja-negara
 * Query params (all optional):
 *   tglSd2026    – cutoff for "s.d." column in 2026 (default 2026-04-24)
 *   tglAwal2026  – start of weekly window in 2026 (default 2026-04-25)
 *   tglAkhir2026 – end of weekly window in 2026 (default 2026-04-29)
 *   tglYoy2025   – cutoff for YoY comparison in 2025 (default 2025-04-29)
 *   tglReal2025  – cutoff for displayed 2025 realisasi (default 2025-05-31)
 */
export const getBelanjaNegaraWeekly = async (req: Request, res: Response) => {
  const {
    tglSd2026,
    tglAwal2026,
    tglAkhir2026,
    tglYoy2025,
    tglReal2025,
  } = req.query as Record<string, string | undefined>;

  // Validate provided dates
  const dateParams = { tglSd2026, tglAwal2026, tglAkhir2026, tglYoy2025, tglReal2025 };
  for (const [name, value] of Object.entries(dateParams)) {
    const error = validateDate(value, name);
    if (error) {
      return res.status(400).json({ success: false, message: error });
    }
  }

  const queryParams: BelanjaNegaraQueryParams = {
    tglSd2026,
    tglAwal2026,
    tglAkhir2026,
    tglYoy2025,
    tglReal2025,
  };

  try {
    const data = await fetchBelanjaNegaraData(queryParams);
    logger.info(
      `[Weekly BN] OK - ${data.length} rows, user=${(req as any).user?.id}`,
    );
    return sendSuccess(res, data as any, "Success", 200);
  } catch (err: any) {
    logger.error(`[Weekly BN] Error: ${err.message}`);
    return sendServerError(res, err.message);
  }
};

/**
 * GET /weekly/pengeluaran-akun/pie
 * Realisasi per jenis belanja (Pegawai, Barang, Modal, Bansos) untuk Pie Chart.
 */
export const getPengeluaranPieChart = async (req: Request, res: Response) => {
  const { tglAkhir } = req.query as Record<string, string | undefined>;
  if (tglAkhir && !DATE_REGEX.test(tglAkhir)) {
    return res.status(400).json({ success: false, message: "Format tglAkhir harus YYYY-MM-DD" });
  }

  try {
    const data = await fetchPengeluaranPieChart(tglAkhir);
    logger.info(`[Weekly Pie] OK - ${data.length} rows, user=${(req as any).user?.id}`);
    return sendSuccess(res, data as any, "Success", 200);
  } catch (err: any) {
    logger.error(`[Weekly Pie] Error: ${err.message}`);
    return sendServerError(res, err.message);
  }
};

/**
 * GET /weekly/pengeluaran-akun/tabel?tglAwal=YYYY-MM-DD&tglAkhir=YYYY-MM-DD
 * Top-10 BKPK tabel realisasi mingguan.
 */
export const getPengeluaranBkpkTabel = async (req: Request, res: Response) => {
  const { tglAwal, tglAkhir } = req.query as Record<string, string | undefined>;
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  if (tglAwal && !DATE_RE.test(tglAwal))
    return res.status(400).json({ success: false, message: "Format tglAwal harus YYYY-MM-DD" });
  if (tglAkhir && !DATE_RE.test(tglAkhir))
    return res.status(400).json({ success: false, message: "Format tglAkhir harus YYYY-MM-DD" });
  try {
    const data = await fetchPengeluaranBkpkTabel(tglAwal, tglAkhir);
    logger.info(`[Weekly BKPK] OK - ${data.length} rows, user=${(req as any).user?.id}`);
    return sendSuccess(res, data as any, "Success", 200);
  } catch (err: any) {
    logger.error(`[Weekly BKPK] Error: ${err.message}`);
    return sendServerError(res, err.message);
  }
};

/**
 * GET /weekly/pengeluaran-fungsi/pie
 * Pie Chart realisasi berdasarkan fungsi.
 */
export const getPengeluaranFungsiPie = async (req: Request, res: Response) => {
  try {
    const data = await fetchPengeluaranFungsiPie();
    logger.info(`[Weekly Fungsi Pie] OK - ${data.length} rows, user=${(req as any).user?.id}`);
    return sendSuccess(res, data as any, "Success", 200);
  } catch (err: any) {
    logger.error(`[Weekly Fungsi Pie] Error: ${err.message}`);
    return sendServerError(res, err.message);
  }
};

/**
 * GET /weekly/pengeluaran-fungsi/tabel
 * Tabel Pagu, Realisasi, Blokir berdasarkan fungsi.
 */
export const getPengeluaranFungsiTabel = async (req: Request, res: Response) => {
  const { tglAkhir } = req.query as Record<string, string | undefined>;
  if (tglAkhir && !DATE_REGEX.test(tglAkhir)) {
    return res.status(400).json({ success: false, message: "Format tglAkhir harus YYYY-MM-DD" });
  }

  try {
    const data = await fetchPengeluaranFungsiTabel(tglAkhir);
    logger.info(`[Weekly Fungsi Tabel] OK - ${data.length} rows, user=${(req as any).user?.id}`);
    return sendSuccess(res, data as any, "Success", 200);
  } catch (err: any) {
    logger.error(`[Weekly Fungsi Tabel] Error: ${err.message}`);
    return sendServerError(res, err.message);
  }
};

/**
 * GET /weekly/realisasi-kl
 * Realisasi 15 K/L dengan Pagu Terbesar
 */
export const getRealisasiKl = async (req: Request, res: Response) => {
  const { tglSd26, tglAwal26, tglAkhir26, tglAkhir25 } = req.query as Record<string, string | undefined>;

  const dateParams = { tglSd26, tglAwal26, tglAkhir26, tglAkhir25 };
  for (const [name, value] of Object.entries(dateParams)) {
    if (value && !DATE_REGEX.test(value)) {
      return res.status(400).json({ success: false, message: `Format ${name} harus YYYY-MM-DD` });
    }
  }

  try {
    const data = await fetchRealisasiKl(dateParams);
    logger.info(`[Weekly Realisasi K/L] OK - ${data.length} rows, user=${(req as any).user?.id}`);
    return sendSuccess(res, data as any, "Success", 200);
  } catch (err: any) {
    logger.error(`[Weekly Realisasi K/L] Error: ${err.message}`);
    return sendServerError(res, err.message);
  }
};

/**
 * GET /weekly/resume-tkd/header
 * Infografis Header Resume TKD
 */
export const getResumeTkdHeader = async (req: Request, res: Response) => {
  const { tglSd26, tglAkhir25 } = req.query as Record<string, string | undefined>;
  const dateParams = { tglSd26, tglAkhir25 };

  for (const [name, value] of Object.entries(dateParams)) {
    if (value && !DATE_REGEX.test(value)) {
      return res.status(400).json({ success: false, message: `Format ${name} harus YYYY-MM-DD` });
    }
  }

  try {
    const data = await fetchResumeTkdHeader(dateParams);
    logger.info(`[Weekly Resume TKD Header] OK, user=${(req as any).user?.id}`);
    return sendSuccess(res, data as any, "Success", 200);
  } catch (err: any) {
    logger.error(`[Weekly Resume TKD Header] Error: ${err.message}`);
    return sendServerError(res, err.message);
  }
};

/**
 * GET /weekly/resume-tkd/body
 * Bar Chart Body Resume TKD
 */
export const getResumeTkdBody = async (req: Request, res: Response) => {
  const { tglAkhir26, tglAkhir25Body } = req.query as Record<string, string | undefined>;
  const dateParams = { tglAkhir26, tglAkhir25Body };

  for (const [name, value] of Object.entries(dateParams)) {
    if (value && !DATE_REGEX.test(value)) {
      return res.status(400).json({ success: false, message: `Format ${name} harus YYYY-MM-DD` });
    }
  }

  try {
    const data = await fetchResumeTkdBody(dateParams);
    logger.info(`[Weekly Resume TKD Body] OK, user=${(req as any).user?.id}`);
    return sendSuccess(res, data as any, "Success", 200);
  } catch (err: any) {
    logger.error(`[Weekly Resume TKD Body] Error: ${err.message}`);
    return sendServerError(res, err.message);
  }
};

/**
 * GET /weekly/progres-mbg
 * MBG Progress Tables
 */
export const getProgresMbg = async (req: Request, res: Response) => {
  const { tglAwal, tglAkhir } = req.query as Record<string, string | undefined>;
  if (tglAwal && !DATE_REGEX.test(tglAwal)) {
    return res.status(400).json({ success: false, message: "Format tglAwal harus YYYY-MM-DD" });
  }
  if (tglAkhir && !DATE_REGEX.test(tglAkhir)) {
    return res.status(400).json({ success: false, message: "Format tglAkhir harus YYYY-MM-DD" });
  }

  try {
    const { fetchProgresMbg } = await import("../services/weekly.services.js");
    const data = await fetchProgresMbg({ tglAwal, tglAkhir });
    logger.info(`[Weekly Progres MBG] OK, user=${(req as any).user?.id}`);
    return sendSuccess(res, data as any, "Success", 200);
  } catch (err: any) {
    logger.error(`[Weekly Progres MBG] Error: ${err.message}`);
    return sendServerError(res, err.message);
  }
};

/**
 * GET /weekly/spasial-mbg?tglAwal=YYYY-MM-DD&tglAkhir=YYYY-MM-DD
 * Realisasi MBG per Provinsi (Progres Spasial)
 */
export const getSpasialMbg = async (req: Request, res: Response) => {
  const { tglAwal, tglAkhir } = req.query as Record<string, string | undefined>;
  if (tglAwal && !DATE_REGEX.test(tglAwal)) {
    return res.status(400).json({ success: false, message: "Format tglAwal harus YYYY-MM-DD" });
  }
  if (tglAkhir && !DATE_REGEX.test(tglAkhir)) {
    return res.status(400).json({ success: false, message: "Format tglAkhir harus YYYY-MM-DD" });
  }

  try {
    const { fetchSpasialMbg } = await import("../services/weekly.services.js");
    const data = await fetchSpasialMbg({ tglAwal, tglAkhir });
    logger.info(`[Weekly Spasial MBG] OK - ${data.length} rows, user=${(req as any).user?.id}`);
    return sendSuccess(res, data as any, "Success", 200);
  } catch (err: any) {
    logger.error(`[Weekly Spasial MBG] Error: ${err.message}`);
    return sendServerError(res, err.message);
  }
};

/**
 * GET /weekly/spasial-mbg/pie-penerima
 * Donut chart: Jumlah Penerima vs Potensi Penerima
 */
export const getSpasialMbgPiePenerima = async (req: Request, res: Response) => {
  try {
    const { fetchSpasialMbgPiePenerima } = await import("../services/weekly.services.js");
    const data = await fetchSpasialMbgPiePenerima();
    logger.info(`[Spasial MBG Pie Penerima] OK, user=${(req as any).user?.id}`);
    return sendSuccess(res, data as any, "Success", 200);
  } catch (err: any) {
    logger.error(`[Spasial MBG Pie Penerima] Error: ${err.message}`);
    return sendServerError(res, err.message);
  }
};

/**
 * GET /weekly/spasial-mbg/pie-sppg
 * Donut chart: Jumlah SPPG vs Rencana SPPG
 */
export const getSpasialMbgPieSppg = async (req: Request, res: Response) => {
  try {
    const { fetchSpasialMbgPieSppg } = await import("../services/weekly.services.js");
    const data = await fetchSpasialMbgPieSppg();
    logger.info(`[Spasial MBG Pie SPPG] OK, user=${(req as any).user?.id}`);
    return sendSuccess(res, data as any, "Success", 200);
  } catch (err: any) {
    logger.error(`[Spasial MBG Pie SPPG] Error: ${err.message}`);
    return sendServerError(res, err.message);
  }
};

/**
 * GET /weekly/spasial-mbg/bar-top10
 * Bar chart: Top-10 Provinsi berdasarkan Jumlah Penerima
 */
export const getSpasialMbgBarTop10 = async (req: Request, res: Response) => {
  try {
    const { fetchSpasialMbgBarTop10 } = await import("../services/weekly.services.js");
    const data = await fetchSpasialMbgBarTop10();
    logger.info(`[Spasial MBG Bar Top10] OK - ${data.length} rows, user=${(req as any).user?.id}`);
    return sendSuccess(res, data as any, "Success", 200);
  } catch (err: any) {
    logger.error(`[Spasial MBG Bar Top10] Error: ${err.message}`);
    return sendServerError(res, err.message);
  }
};

