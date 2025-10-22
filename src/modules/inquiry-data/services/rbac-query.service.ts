import type { User, RbacCondition } from "../types/index.js";

/**
 * RBAC Query Service
 * Handles role-based access control for SQL queries
 */

export class RbacQueryService {
  /**
   * Get RBAC condition based on user role/jurisdiction
   */
  getRbacCondition(user: any): null | RbacCondition {
    try {
      if (!user || !user.role) return null;
      const role = String(user.role);
      
      // Unrestricted roles
      if (role === "super_admin" || role === "co_admin" || role === "kantor_pusat") {
        return null;
      }
      
      // Kanwil restriction
      if (role === "kanwil_djpb") {
        const kd = user.kd_kanwil || user.kdkanwil || user.kdKanwil;
        if (!kd) {
          return { error: "Missing kd_kanwil for kanwil user" };
        }
        const safeVal = String(kd).replace(/'/g, "''");
        return { clause: `main.kdkanwil = '${safeVal}'` };
      }
      
      // KPPN restriction
      if (role === "kppn") {
        const kd = user.kd_kppn || user.kdkppn || user.kdKppn;
        if (!kd) {
          return { error: "Missing kd_kppn for kppn user" };
        }
        const safeVal = String(kd).replace(/'/g, "''");
        return { clause: `main.kdkppn = '${safeVal}'` };
      }
      
      // Other roles: currently no restriction
      return null;
    } catch (e) {
      return null;
    }
  }

  /**
   * Inject RBAC WHERE clause into the SQL
   */
  applyRbacToQuery(rawSql: string, user: any): string {
    const cond = this.getRbacCondition(user);
    if (!cond) return rawSql;
    if ((cond as any).error) {
      const err: any = new Error((cond as any).error);
      err.statusCode = 403;
      throw err;
    }
    const clause = (cond as any).clause;
    if (!clause) return rawSql;

    // Normalize SQL (strip trailing semicolons)
    let sql = String(rawSql).replace(/;+\s*$/g, "");
    const lower = sql.toLowerCase();

    // Find keyword positions
    const idxGroup = lower.search(/\bgroup\s+by\b/);
    const idxOrder = lower.search(/\border\s+by\b/);
    const idxLimit = lower.search(/\blimit\b/);
    const idxHaving = lower.search(/\bhaving\b/);

    // Determine insertion point
    let insertAt = sql.length;
    const candidates = [idxGroup, idxHaving, idxOrder, idxLimit].filter((i) => i >= 0);
    if (candidates.length > 0) {
      insertAt = Math.min(...candidates);
    }

    const idxWhere = lower.search(/\bwhere\b/);
    const hasWhere = idxWhere >= 0 && idxWhere < insertAt;

    const before = sql.slice(0, insertAt).trimEnd();
    const after = sql.slice(insertAt);
    const glue = hasWhere ? ` AND (${clause}) ` : ` WHERE (${clause}) `;

    return `${before}${glue}${after}`;
  }
}
