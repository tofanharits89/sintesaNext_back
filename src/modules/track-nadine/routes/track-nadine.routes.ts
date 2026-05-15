import express from "express";
import type { Request, Response } from "express";
import { authenticate, requireRole } from "../../../middleware/auth.js";
import { getApi, getApiKonsep } from "../controllers/getApi.js";
import { notaDetail } from "../controllers/notaDetail.js";
import { konsepDetail } from "../controllers/konsepDetail.js";
import { updateToken } from "../controllers/cektoken.js";

const router = express.Router();

/**
 * GET /api/disposisi
 * Query params: limit, offset, search
 */
router.get("/disposisi", authenticate, requireRole("nadine", "view"), async (req: Request, res: Response) => {
  try {
    const { limit, offset = 0, search } = req.query as any;
    const payload = {
      limit: limit ? parseInt(String(limit)) : undefined,
      offset: offset ? parseInt(String(offset)) : 0,
      keyword: search ? String(search) : undefined,
    };
    const io = req.app.get("io");
    const data = await getApi(payload, io);
    return res.json({ success: true, data });
  } catch (error: any) {
    return res
      .status(500)
      .json({ success: false, message: error?.message || "Failed to fetch disposisi" });
  }
});

/**
 * GET /api/disposisi/detail/:id/:token
 */
router.get("/disposisi/detail/:id/:token", authenticate, requireRole("nadine", "view"), async (req: Request, res: Response) => {
  try {
    const idParam = req.params.id;
    const tokenParam = req.params.token;
    const id = Array.isArray(idParam) ? idParam[0] : idParam;
    const token = Array.isArray(tokenParam) ? tokenParam[0] : tokenParam;
    const io = req.app.get("io");
    const data = await notaDetail(id, io, token);
    return res.json({ success: true, id, data });
  } catch (error: any) {
    return res
      .status(500)
      .json({ success: false, message: error?.message || "Failed to fetch detail" });
  }
});

/**
 * GET /api/konsep/detail/:id/:token
 */
router.get("/konsep/detail/:id/:token", authenticate, requireRole("nadine", "view"), async (req: Request, res: Response) => {
  try {
    const idParam = req.params.id;
    const tokenParam = req.params.token;
    const id = Array.isArray(idParam) ? idParam[0] : idParam;
    const token = Array.isArray(tokenParam) ? tokenParam[0] : tokenParam;
    const data = await konsepDetail(id, token);
    return res.json({ success: true, id, data });
  } catch (error: any) {
    return res
      .status(500)
      .json({ success: false, message: error?.message || "Failed to fetch konsep detail" });
  }
});

/**
 * GET /update-token
 */
router.get("/update-token", authenticate, requireRole("nadine", "view"), async (req: Request, res: Response) => {
  try {
    const data = await updateToken();
    return res.json({ statustoken: true, data });
  } catch (error: any) {
    return res
      .status(500)
      .json({ success: false, message: error?.message || "Failed to update token" });
  }
});

/**
 * GET /api/keluar
 * Query params: limit, offset, general
 */
router.get("/keluar", authenticate, requireRole("nadine", "view"), async (req: Request, res: Response) => {
  try {
    const { limit, offset = 0, general } = req.query as any;
    const payload = {
      limit: limit ? parseInt(String(limit)) : undefined,
      offset: offset ? parseInt(String(offset)) : 0,
      general: general ? String(general) : undefined,
    };
    const io = req.app.get("io");
    const data = await getApiKonsep(payload, io);
    return res.json({ success: true, data });
  } catch (error: any) {
    return res
      .status(500)
      .json({ success: false, message: error?.message || "Failed to fetch konsep" });
  }
});

export default router;
