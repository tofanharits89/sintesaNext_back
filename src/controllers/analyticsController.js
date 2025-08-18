import { LoginHistoryService } from "../services/loginHistoryService.js";
import logger from "../config/logger.js";

/**
 * Get weekly login statistics
 */
export const getWeeklyLoginStats = async (req, res) => {
  try {
    const { days = 7 } = req.query;
    const stats = await LoginHistoryService.getWeeklyStats(parseInt(days));

    const startDate = new Date();
    startDate.setDate(startDate.getDate() - parseInt(days) + 1);

    const endDate = new Date();

    res.json({
      success: true,
      data: stats,
      period: {
        startDate: startDate.toISOString().split("T")[0],
        endDate: endDate.toISOString().split("T")[0],
        days: parseInt(days),
      },
    });
  } catch (error) {
    logger.error("Error getting weekly login stats:", error);
    res.status(500).json({
      success: false,
      message: "Failed to get weekly login statistics",
      error: error.message,
    });
  }
};

/**
 * Get detailed login history
 */
export const getLoginHistory = async (req, res) => {
  try {
    const { startDate, endDate, limit = 100, offset = 0, userId } = req.query;

    const result = await LoginHistoryService.getLoginHistory({
      startDate,
      endDate,
      limit,
      offset,
      userId,
    });

    res.json({
      success: true,
      ...result,
    });
  } catch (error) {
    logger.error("Error getting login history:", error);
    res.status(500).json({
      success: false,
      message: "Failed to get login history",
      error: error.message,
    });
  }
};

import { MenuUsage } from "../models/index.js";
import { Op } from "sequelize";

/**
 * Record a menu usage event
 */
export const recordMenuUsage = async (req, res) => {
  try {
    const { menu, submenu, path } = req.body || {};
    if (!menu) {
      return res
        .status(400)
        .json({ success: false, message: "menu is required" });
    }

    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const xff = req.headers["x-forwarded-for"];
    const ip = Array.isArray(xff)
      ? xff[0]
      : typeof xff === "string"
      ? xff.split(",")[0].trim()
      : req.ip;

    await MenuUsage.create({
      user_id: userId,
      menu,
      submenu: submenu || null,
      path: path || null,
      ip_address: ip || null,
    });

    return res.json({ success: true });
  } catch (error) {
    logger.error("Error recording menu usage:", error);
    res
      .status(500)
      .json({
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
export const getTopMenuUsage = async (req, res) => {
  try {
    const { month, limit = 50 } = req.query;
    const now = new Date();
    const [y, m] = (
      month ||
      `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`
    )
      .split("-")
      .map(Number);

    const start = new Date(y, m - 1, 1, 0, 0, 0, 0);
    const end = new Date(y, m, 0, 23, 59, 59, 999); // last day of month

    // Fetch counts grouped by menu+submenu within month
    const rows = await MenuUsage.findAll({
      attributes: [
        "menu",
        "submenu",
        [
          MenuUsage.sequelize.fn("COUNT", MenuUsage.sequelize.col("id")),
          "count",
        ],
      ],
      where: {
        created_at: { [Op.between]: [start, end] },
      },
      group: ["menu", "submenu"],
      raw: true,
    });

    // Flatten to submenu rows with resolved count
    const submenuRows = rows
      .map((r) => ({
        menu: r.menu,
        submenu: r.submenu || null,
        count: Number(r.count) || 0,
      }))
      .filter((r) => r.submenu); // only count submenus for top list

    // Sort by count desc and take top N
    submenuRows.sort((a, b) => b.count - a.count);
    const topSubmenus = submenuRows.slice(0, Number(limit));

    // Group back by parent and compute parent totals from included submenus
    const parentMap = new Map();
    for (const item of topSubmenus) {
      if (!parentMap.has(item.menu)) parentMap.set(item.menu, []);
      parentMap
        .get(item.menu)
        .push({ submenu: item.submenu, count: item.count });
    }

    const result = Array.from(parentMap.entries())
      .map(([menu, items]) => ({
        menu,
        total: items.reduce((sum, it) => sum + it.count, 0),
        items,
      }))
      .sort((a, b) => b.total - a.total);

    return res.json({
      success: true,
      data: result,
      period: { month: `${y}-${String(m).padStart(2, "0")}` },
      limit: Number(limit),
    });
  } catch (error) {
    logger.error("Error getting top menu usage:", error);
    res
      .status(500)
      .json({
        success: false,
        message: "Failed to get menu usage",
        error: error.message,
      });
  }
};
