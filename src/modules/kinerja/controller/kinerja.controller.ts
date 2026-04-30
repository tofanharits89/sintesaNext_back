import { Request, Response } from "express";
import { sendSuccess, sendServerError } from "../../../utils/responseHelpers.js";
import * as svc from "../services/kinerja.service.js";

export async function getIsu(req: Request, res: Response): Promise<void> {
  try {
    const { thang = "", dept = "", periode = "" } = req.query as Record<string, string>;
    const data = await svc.getIsu(thang, dept, periode);
    sendSuccess(res, data as unknown as Record<string, unknown>[]);
  } catch (err) {
    console.error("[kinerja/isu] Error:", (err as Error).message);
    sendServerError(res, (err as Error).message);
  }
}

export async function getTren(req: Request, res: Response): Promise<void> {
  try {
    const { thang = "", dept = "", periode = "" } = req.query as Record<string, string>;
    const data = await svc.getTren(thang, dept, periode);
    sendSuccess(res, data as unknown as Record<string, unknown>[]);
  } catch (err) {
    console.error("[kinerja/tren] Error:", (err as Error).message);
    sendServerError(res, (err as Error).message);
  }
}

export async function getOutput(req: Request, res: Response): Promise<void> {
  try {
    const { thang = "", dept = "", periode = "" } = req.query as Record<string, string>;
    const data = await svc.getOutput(thang, dept, periode);
    sendSuccess(res, data as unknown as Record<string, unknown>[]);
  } catch (err) {
    console.error("[kinerja/output] Error:", (err as Error).message);
    sendServerError(res, (err as Error).message);
  }
}

export async function getTemuan(req: Request, res: Response): Promise<void> {
  try {
    const { thang = "", dept = "", periode = "" } = req.query as Record<string, string>;
    const data = await svc.getTemuan(thang, dept, periode);
    sendSuccess(res, data as unknown as Record<string, unknown>[]);
  } catch (err) {
    console.error("[kinerja/temuan] Error:", (err as Error).message);
    sendServerError(res, (err as Error).message);
  }
}

export async function getIkpa(req: Request, res: Response): Promise<void> {
  try {
    const { dept = "", periode = "" } = req.query as Record<string, string>;
    const data = await svc.getIkpa(dept, periode);
    sendSuccess(res, data as unknown as Record<string, unknown>[]);
  } catch (err) {
    console.error("[kinerja/ikpa] Error:", (err as Error).message);
    sendServerError(res, (err as Error).message);
  }
}

export async function postIsu(req: Request, res: Response): Promise<void> {
  try {
    const user = (req as unknown as { user: { username: string } }).user;
    await svc.saveIsu({ ...req.body, username: user?.username ?? "" });
    sendSuccess(res, null, "ok");
  } catch (err) {
    console.error("[kinerja/postIsu] Error:", (err as Error).message);
    sendServerError(res, (err as Error).message);
  }
}

export async function postTren(req: Request, res: Response): Promise<void> {
  try {
    const user = (req as unknown as { user: { username: string } }).user;
    await svc.saveTren({ ...req.body, username: user?.username ?? "" });
    sendSuccess(res, null, "ok");
  } catch (err) {
    console.error("[kinerja/postTren] Error:", (err as Error).message);
    sendServerError(res, (err as Error).message);
  }
}

export async function postOutput(req: Request, res: Response): Promise<void> {
  try {
    const user = (req as unknown as { user: { username: string } }).user;
    await svc.saveOutput({ ...req.body, username: user?.username ?? "" });
    sendSuccess(res, null, "ok");
  } catch (err) {
    console.error("[kinerja/postOutput] Error:", (err as Error).message);
    sendServerError(res, (err as Error).message);
  }
}

export async function postTemuan(req: Request, res: Response): Promise<void> {
  try {
    const user = (req as unknown as { user: { username: string } }).user;
    await svc.saveTemuan({ ...req.body, username: user?.username ?? "" });
    sendSuccess(res, null, "ok");
  } catch (err) {
    console.error("[kinerja/postTemuan] Error:", (err as Error).message);
    sendServerError(res, (err as Error).message);
  }
}

export async function postIkpa(req: Request, res: Response): Promise<void> {
  try {
    const user = (req as unknown as { user: { username: string } }).user;
    await svc.saveIkpa({ ...req.body, username: user?.username ?? "" });
    sendSuccess(res, null, "ok");
  } catch (err) {
    console.error("[kinerja/postIkpa] Error:", (err as Error).message);
    sendServerError(res, (err as Error).message);
  }
}

export async function delTemuan(req: Request, res: Response): Promise<void> {
  try {
    await svc.deleteTemuan(Number(req.params.id));
    sendSuccess(res, null, "deleted");
  } catch (err) {
    console.error("[kinerja/delTemuan] Error:", (err as Error).message);
    sendServerError(res, (err as Error).message);
  }
}

export async function delOutput(req: Request, res: Response): Promise<void> {
  try {
    await svc.deleteOutput(Number(req.params.id));
    sendSuccess(res, null, "deleted");
  } catch (err) {
    console.error("[kinerja/delOutput] Error:", (err as Error).message);
    sendServerError(res, (err as Error).message);
  }
}

export async function delIkpa(req: Request, res: Response): Promise<void> {
  try {
    await svc.deleteIkpa(Number(req.params.id));
    sendSuccess(res, null, "deleted");
  } catch (err) {
    console.error("[kinerja/delIkpa] Error:", (err as Error).message);
    sendServerError(res, (err as Error).message);
  }
}
