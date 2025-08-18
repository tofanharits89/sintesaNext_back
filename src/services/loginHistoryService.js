import { UserLoginHistory, User } from "../models/index.js";
import { Op } from "sequelize";
import sequelize from "../config/sequelize.js";
import { lookupIpLocation } from "../utils/ip-location.js";
import logger from "../config/logger.js";

export class LoginHistoryService {
  /**
   * Record a login event
   */
  static async recordLogin(userId, ipAddress, userAgent) {
    try {
      const loginRecord = await UserLoginHistory.create({
        user_id: userId,
        login_timestamp: new Date(),
        ip_address: ipAddress,
        user_agent: userAgent,
      });

      // Try to enrich with location in background (non-blocking for login flow)
      (async () => {
        try {
          const location = await lookupIpLocation(ipAddress);
          if (location) {
            await loginRecord.update({ location });
          }
        } catch (e) {
          logger.debug(
            `Login history location enrichment failed: ${e.message}`
          );
        }
      })();

      return loginRecord;
    } catch (error) {
      console.error("Error recording login:", error);
      throw error;
    }
  }

  /**
   * Get weekly login statistics (distinct users per day)
   */
  static async getWeeklyStats(daysBack = 7) {
    try {
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - daysBack);
      startDate.setHours(0, 0, 0, 0);

      const endDate = new Date();
      endDate.setHours(23, 59, 59, 999);

      const stats = await UserLoginHistory.findAll({
        attributes: [
          [
            sequelize.fn("DATE", sequelize.col("login_timestamp")),
            "login_date",
          ],
          [
            sequelize.fn(
              "COUNT",
              sequelize.fn("DISTINCT", sequelize.col("user_id"))
            ),
            "distinct_users",
          ],
          [sequelize.fn("COUNT", sequelize.col("id")), "total_logins"],
        ],
        where: {
          login_timestamp: {
            [Op.between]: [startDate, endDate],
          },
        },
        group: [sequelize.fn("DATE", sequelize.col("login_timestamp"))],
        order: [
          [sequelize.fn("DATE", sequelize.col("login_timestamp")), "ASC"],
        ],
        raw: true,
      });

      // Fill in missing days with zero counts
      const result = [];
      const dayNames = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

      for (let i = daysBack - 1; i >= 0; i--) {
        const date = new Date();
        date.setDate(date.getDate() - i);
        const dateStr = date.toISOString().split("T")[0];
        const dayName = dayNames[date.getDay()];

        const stat = stats.find((s) => s.login_date === dateStr);
        result.push({
          date: dateStr,
          day: dayName,
          distinctUsers: stat ? parseInt(stat.distinct_users) : 0,
          totalLogins: stat ? parseInt(stat.total_logins) : 0,
        });
      }

      return result;
    } catch (error) {
      console.error("Error getting weekly stats:", error);
      throw error;
    }
  }

  /**
   * Get detailed login history with pagination
   */
  static async getLoginHistory(options = {}) {
    try {
      const { startDate, endDate, limit = 100, offset = 0, userId } = options;

      const whereClause = {};

      if (startDate && endDate) {
        whereClause.login_timestamp = {
          [Op.between]: [new Date(startDate), new Date(endDate)],
        };
      }

      if (userId) {
        whereClause.user_id = userId;
      }

      const { count, rows } = await UserLoginHistory.findAndCountAll({
        where: whereClause,
        include: [
          {
            model: User,
            as: "user",
            attributes: ["id", "name", "username", "role"],
          },
        ],
        order: [["login_timestamp", "DESC"]],
        limit: parseInt(limit),
        offset: parseInt(offset),
      });

      return {
        data: rows.map((record) => ({
          id: record.id,
          userId: record.user_id,
          userName: record.user?.name,
          username: record.user?.username,
          userRole: record.user?.role,
          loginTimestamp: record.login_timestamp,
          ipAddress: record.ip_address,
          userAgent: record.user_agent,
          location: record.location || null,
          createdAt: record.created_at,
        })),
        pagination: {
          total: count,
          limit: parseInt(limit),
          offset: parseInt(offset),
          hasMore: offset + limit < count,
        },
      };
    } catch (error) {
      console.error("Error getting login history:", error);
      throw error;
    }
  }
}
