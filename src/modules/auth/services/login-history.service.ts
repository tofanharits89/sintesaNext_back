import { Op, fn, col, literal, QueryTypes } from 'sequelize';
import sequelize from '../../../config/sequelize.js';
import { User, UserLoginHistory } from '../../../models/index.js';

const JAKARTA_TZ = "Asia/Jakarta";

function formatJakartaDateKey(date: Date): string {
  // en-CA yields YYYY-MM-DD which matches our API date shape
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: JAKARTA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function jakartaKeyShift(baseKey: string, deltaDays: number): string {
  // Use a stable "noon WIB" anchor so day shifts are predictable.
  const anchor = new Date(`${baseKey}T12:00:00+07:00`);
  anchor.setUTCDate(anchor.getUTCDate() + deltaDays);
  return formatJakartaDateKey(anchor);
}

function jakartaDayBoundaryUtc(key: string, endOfDay: boolean): Date {
  // Parse Jakarta local time into an absolute UTC instant
  return new Date(`${key}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}+07:00`);
}

export class LoginHistoryService {
  static async recordLogin(userId: string, ip?: string | null, ua?: string | null, location?: string | null) {
    try {
      await (UserLoginHistory as any).create({
        user_id: userId,
        login_timestamp: new Date(),
        ip_address: ip || null,
        user_agent: ua || null,
        location: location || null,
      });
      return true;
    } catch (e) {
      // Non-fatal: do not block login on analytics failure
      return false;
    }
  }

  static async getWeeklyStats(days: number = 7) {
    const safeDays = Number.isFinite(days) ? Math.max(1, Math.floor(days)) : 7;

    // Define the requested window in Asia/Jakarta (WIB) and convert to UTC instants for querying.
    const todayKey = formatJakartaDateKey(new Date());
    const startKey = jakartaKeyShift(todayKey, -(safeDays - 1));
    const start = jakartaDayBoundaryUtc(startKey, false);
    const end = jakartaDayBoundaryUtc(todayKey, true);

    // Bucket by Jakarta date explicitly to avoid timezone drift.
    const dateExpr = `(login_timestamp AT TIME ZONE '${JAKARTA_TZ}')::date`;
    const rows = await sequelize.query<any>(
      `SELECT ${dateExpr} AS date,
              COUNT(*) AS "totalLogins",
              COUNT(DISTINCT user_id) AS "distinctUsers"
         FROM user_login_history
        WHERE login_timestamp BETWEEN :start AND :end
        GROUP BY ${dateExpr}
        ORDER BY ${dateExpr} ASC`,
      {
        replacements: { start, end },
        type: QueryTypes.SELECT
      }
    );

    // Ensure rows is an array - add defensive check
    if (!Array.isArray(rows)) {
      console.error('Unexpected query result format. Expected array, got:', typeof rows, rows);
      throw new Error('Query result is not iterable');
    }

    // Fill missing days with zeroes to keep chart continuous
    const map = new Map<string, { distinctUsers: number; totalLogins: number }>();
    for (const r of rows) {
      const key = String((r as any).date).slice(0, 10);
      map.set(key, {
        distinctUsers: Number((r as any).distinctUsers) || 0,
        totalLogins: Number((r as any).totalLogins) || 0,
      });
    }

    const result: Array<{ date: string; distinctUsers: number; totalLogins: number }> = [];
    for (let i = 0; i < safeDays; i++) {
      const key = jakartaKeyShift(startKey, i);
      const v = map.get(key) || { distinctUsers: 0, totalLogins: 0 };
      result.push({ date: key, ...v });
    }
    return result;
  }

  static async getLoginHistory(opts: { startDate?: string; endDate?: string; limit?: number; offset?: number; userId?: string; }) {
    const limit = Math.max(0, Number(opts.limit ?? 20));
    const offset = Math.max(0, Number(opts.offset ?? 0));
    const where: any = {};
    if (opts.startDate) {
      const sd = new Date(opts.startDate);
      sd.setHours(0, 0, 0, 0);
      where.login_timestamp = { ...(where.login_timestamp || {}), [Op.gte]: sd };
    }
    if (opts.endDate) {
      const ed = new Date(opts.endDate);
      ed.setHours(23, 59, 59, 999);
      where.login_timestamp = { ...(where.login_timestamp || {}), [Op.lte]: ed };
    }
    if (opts.userId) {
      where.user_id = opts.userId;
    }

    try {
      // First test if the table exists and is accessible
      await (UserLoginHistory as any).findOne({ limit: 1 });

      const { rows, count } = await (UserLoginHistory as any).findAndCountAll({
        where,
        include: [
          {
            model: User as any,
            as: 'user',
            attributes: ['id', 'username', 'name', 'role', 'nmkanwil', 'nmkppn', 'kdkanwil', 'kdkppn'],
          },
        ],
        order: [['login_timestamp', 'DESC']],
        limit: limit || undefined,
        offset,
      });

      const data = (rows as any[]).map((row) => ({
        id: (row as any).id,
        userId: (row as any).user_id,
        userName: (row as any).user?.name || (row as any).user?.username || '',
        username: (row as any).user?.username || '',
        userRole: (row as any).user?.role || '',
        loginTimestamp: (row as any).login_timestamp?.toISOString?.() || String((row as any).login_timestamp),
        ipAddress: (row as any).ip_address || null,
        userAgent: (row as any).user_agent || '',
        location: (row as any).location || null,
        nmkanwil: (row as any).user?.nmkanwil || null,
        nmkppn: (row as any).user?.nmkppn || null,
        kdkanwil: (row as any).user?.kdkanwil || null,
        kdkppn: (row as any).user?.kdkppn || null,
        createdAt: (row as any).created_at?.toISOString?.() || String((row as any).created_at),
      }));

      return {
        data,
        pagination: {
          total: Number(count) || 0,
          limit,
          offset,
          hasMore: offset + (limit || 0) < Number(count || 0),
        },
      };
    } catch (error: any) {
      console.error('[LoginHistoryService] Error in getLoginHistory:', error);
      throw error;
    }
  }
}

export default LoginHistoryService;
