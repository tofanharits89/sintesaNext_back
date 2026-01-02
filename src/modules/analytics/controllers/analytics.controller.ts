import type { Request, Response } from "express";
import { LoginHistoryService } from '../../auth/services/login-history.service.js';
import logger from '../../../config/logger.js';
import { MenuUsage } from '../../../models/index.js';
import { Op } from "sequelize";

/**
 * Get weekly login statistics
 */
export const getWeeklyLoginStats = async (req: Request, res: Response) => {
  try {
    const { days = 7 } = (req as any).query;
    const daysNum = Math.max(1, parseInt(days as string) || 7);
    const stats = await LoginHistoryService.getWeeklyStats(daysNum);
    const periodStart = (stats as any[])?.[0]?.date;
    const periodEnd = (stats as any[])?.[(stats as any[]).length - 1]?.date;

    res.setHeader("Cache-Control", "no-store");
    return res.json({
      success: true,
      data: stats,
      period: {
        startDate: periodStart,
        endDate: periodEnd,
        days: daysNum,
      },
    });
  } catch (error: any) {
    logger.error("Error getting weekly login stats:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to get weekly login statistics",
      error: error.message,
    });
  }
};

/**
 * Get detailed login history
 */
export const getLoginHistory = async (req: Request, res: Response) => {
  try {
    const { startDate, endDate, limit = 100, offset = 0, userId } = (req as any).query;

    const result = await LoginHistoryService.getLoginHistory({
      startDate,
      endDate,
      limit,
      offset,
      userId,
    } as any);

    return res.json({
      success: true,
      ...(result as any),
    });
  } catch (error: any) {
    logger.error("Error getting login history:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to get login history",
      error: error.message,
    });
  }
};

/**
 * Record a menu usage event
 */
export const recordMenuUsage = async (req: Request, res: Response) => {
  try {
    const { menu, submenu, path } = (req as any).body || {};
    if (!menu) {
      return res.status(400).json({ success: false, message: "menu is required" });
    }

    const userId = (req as any).user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const xff = (req.headers as any)["x-forwarded-for"] as string | string[] | undefined;
    const ip = Array.isArray(xff)
      ? xff[0]
      : typeof xff === "string"
        ? xff.split(",")[0].trim()
        : (req as any).ip;

    await (MenuUsage as any).create({
      user_id: userId,
      menu,
      submenu: submenu || null,
      path: path || null,
      ip_address: ip || null,
    });

    return res.json({ success: true });
  } catch (error: any) {
    logger.error("Error recording menu usage:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to record menu usage",
      error: error.message,
    });
  }
};

/**
 * Get top menu usage for a given month
 * Returns grouped structure: parent totals with nested submenu items (limited globally)
 */
export const getTopMenuUsage = async (req: Request, res: Response) => {
  try {
    const { month, limit = 50 } = (req as any).query;
    const now = new Date();
    const [y, m] = ((month as string) || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`)
      .split("-")
      .map(Number);

    const start = new Date(y, m - 1, 1, 0, 0, 0, 0);
    const end = new Date(y, m, 0, 23, 59, 59, 999); // last day of month

    logger.debug(`[MenuUsage] Querying for month: ${y}-${String(m).padStart(2, "0")}, range: ${start} to ${end}`);

    // Fetch counts grouped by menu+submenu within month
    const rows = await (MenuUsage as any).findAll({
      attributes: [
        "menu",
        "submenu",
        [(MenuUsage as any).sequelize.fn("COUNT", (MenuUsage as any).sequelize.col("id")), "count"],
      ],
      where: {
        created_at: { [Op.between]: [start, end] },
      },
      group: ["menu", "submenu"],
      raw: true,
    });

    logger.debug(`[MenuUsage] Found ${rows.length} menu usage records for the month`);

    // Flatten to submenu rows with resolved count
    const submenuRows = (rows as any[])
      .map((r) => ({ menu: (r as any).menu, submenu: (r as any).submenu || null, count: Number((r as any).count) || 0 }))
      .filter((r) => (r as any).submenu);

    logger.debug(`[MenuUsage] After filtering submenus: ${submenuRows.length} records`);

    // Sort by count desc and take top N
    submenuRows.sort((a, b) => (b as any).count - (a as any).count);
    const topSubmenus = submenuRows.slice(0, Number(limit));

    logger.debug(`[MenuUsage] Top ${topSubmenus.length} submenus selected`);

    // Group back by parent and compute parent totals from included submenus
    const parentMap = new Map<string, Array<{ submenu: string; count: number }>>();
    for (const item of topSubmenus as any[]) {
      if (!parentMap.has((item as any).menu)) parentMap.set((item as any).menu, []);
      parentMap.get((item as any).menu)!.push({ submenu: (item as any).submenu, count: (item as any).count });
    }

    const result = Array.from(parentMap.entries())
      .map(([menu, items]) => ({ menu, total: items.reduce((sum, it) => sum + it.count, 0), items }))
      .sort((a, b) => b.total - a.total);

    return res.json({
      success: true,
      data: result,
      period: { month: `${y}-${String(m).padStart(2, "0")}` },
      limit: Number(limit),
      debug: { recordsQueried: rows.length, submenuRecords: submenuRows.length, parentsFound: result.length },
    });
  } catch (error: any) {
    logger.error("Error getting top menu usage:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to get menu usage",
      error: error.message,
    });
  }
};
