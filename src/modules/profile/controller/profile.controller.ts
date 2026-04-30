import type { Request, Response } from "express";
import logger from "../../../config/logger.js";
import { sendSuccess, sendServerError } from "../../../utils/responseHelpers.js";
import type { AuthUser } from "../../../utils/userContext.js";
import type { ProfileQueryParams } from "../types/profile.types.js";
import {
  fetchDipa,
  fetchJenbel,
  fetchProgram,
  fetchPerbandingan,
  fetchRpd,
  fetchSatker,
  fetchTren,
  fetchBkpk,
  fetchDukman,
  fetchTrenJenbel,
  fetchIkpa,
} from "../services/profile.services.js";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function extractParams(req: Request): ProfileQueryParams {
  const q = req.query as Record<string, string>;
  return {
    thang: q.thang || "2026",
    dept: q.dept || "000",
    unit: q.unit || "00",
    prov: q.prov || "00",
  };
}

function getUser(req: Request): AuthUser {
  return (req as any).user as AuthUser;
}

function handleError(res: Response, error: unknown, endpoint: string): Response {
  const err = error as any;
  logger.error(`[profile/${endpoint}] ${err?.message || String(error)}`);
  if (err?.statusCode === 400) {
    return res.status(400).json({ success: false, error: err.message });
  }
  if (err?.statusCode === 403) {
    return res.status(403).json({ success: false, error: err.message });
  }
  return sendServerError(res, "Database error");
}

// ─── Controllers ──────────────────────────────────────────────────────────────

export const getDipa = async (req: Request, res: Response) => {
  try {
    const params = extractParams(req);
    logger.info(
      `[profile/dipa] thang=${params.thang} dept=${params.dept} unit=${params.unit} prov=${params.prov}`,
    );
    const data = await fetchDipa(params, getUser(req));
    return sendSuccess(res, data as any, "Success");
  } catch (error) {
    return handleError(res, error, "dipa");
  }
};

export const getJenbel = async (req: Request, res: Response) => {
  try {
    const params = extractParams(req);
    logger.info(`[profile/jenbel] thang=${params.thang} dept=${params.dept}`);
    const data = await fetchJenbel(params, getUser(req));
    return sendSuccess(res, data as any, "Success");
  } catch (error) {
    return handleError(res, error, "jenbel");
  }
};

export const getProgram = async (req: Request, res: Response) => {
  try {
    const params = extractParams(req);
    logger.info(`[profile/program] thang=${params.thang} dept=${params.dept}`);
    const data = await fetchProgram(params, getUser(req));
    return sendSuccess(res, data as any, "Success");
  } catch (error) {
    return handleError(res, error, "program");
  }
};

export const getPerbandingan = async (req: Request, res: Response) => {
  try {
    const params = extractParams(req);
    logger.info(`[profile/perbandingan] thang=${params.thang} dept=${params.dept}`);
    const data = await fetchPerbandingan(params, getUser(req));
    return sendSuccess(res, data as any, "Success");
  } catch (error) {
    return handleError(res, error, "perbandingan");
  }
};

export const getRpd = async (req: Request, res: Response) => {
  try {
    const params = extractParams(req);
    logger.info(`[profile/rpd] thang=${params.thang} dept=${params.dept}`);
    const data = await fetchRpd(params, getUser(req));
    return sendSuccess(res, data as any, "Success");
  } catch (error) {
    return handleError(res, error, "rpd");
  }
};

export const getSatker = async (req: Request, res: Response) => {
  try {
    const params = extractParams(req);
    logger.info(`[profile/satker] thang=${params.thang} dept=${params.dept}`);
    const data = await fetchSatker(params, getUser(req));
    return sendSuccess(res, data as any, "Success");
  } catch (error) {
    return handleError(res, error, "satker");
  }
};

export const getTren = async (req: Request, res: Response) => {
  try {
    const params = extractParams(req);
    logger.info(`[profile/tren] thang=${params.thang} dept=${params.dept}`);
    const data = await fetchTren(params, getUser(req));
    return sendSuccess(res, data as any, "Success");
  } catch (error) {
    return handleError(res, error, "tren");
  }
};

export const getBkpk = async (req: Request, res: Response) => {
  try {
    const params = extractParams(req);
    logger.info(`[profile/bkpk] thang=${params.thang} dept=${params.dept}`);
    const data = await fetchBkpk(params, getUser(req));
    return sendSuccess(res, data as any, "Success");
  } catch (error) {
    return handleError(res, error, "bkpk");
  }
};

export const getDukman = async (req: Request, res: Response) => {
  try {
    const params = extractParams(req);
    logger.info(`[profile/dukman] thang=${params.thang} dept=${params.dept}`);
    const data = await fetchDukman(params, getUser(req));
    return sendSuccess(res, data as any, "Success");
  } catch (error) {
    return handleError(res, error, "dukman");
  }
};

export const getTrenJenbel = async (req: Request, res: Response) => {
  try {
    const params = extractParams(req);
    logger.info(`[profile/trenjenbel] thang=${params.thang} dept=${params.dept}`);
    const data = await fetchTrenJenbel(params, getUser(req));
    return sendSuccess(res, data as any, "Success");
  } catch (error) {
    return handleError(res, error, "trenjenbel");
  }
};

export const getIkpa = async (req: Request, res: Response) => {
  try {
    const params = extractParams(req);
    logger.info(`[profile/ikpa] thang=${params.thang} dept=${params.dept}`);
    const data = await fetchIkpa(params, getUser(req));
    return sendSuccess(res, data as any, "Success");
  } catch (error) {
    return handleError(res, error, "ikpa");
  }
};
