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
      if (role === "super_admin" || role === "co_admin" || role === "kantor_pusat" || role === "ditpa") {
        return null;
      }

      // Kanwil restriction
      if (role === "kanwil_djpb") {
        const kd = user.kdkanwil;
        if (!kd) {
          return { error: "Missing kdkanwil for kanwil user" };
        }
        const safeVal = String(kd).replace(/'/g, "''");
        return { clause: `main.kdkanwil = '${safeVal}'` };
      }

      // KPPN restriction
      if (role === "kppn") {
        const kd = user.kdkppn;
        if (!kd) {
          return { error: "Missing kdkppn for kppn user" };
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
    let clause = (cond as any).clause;
    if (!clause) return rawSql;

    // Detect the first table alias in the FROM clause to replace 'main.'
    // This prevents "missing FROM-clause entry for table 'main'" errors
    const fromMatch = rawSql.match(/FROM\s+([^\s\(\)]+)(?:\s+(?:AS\s+)?([a-zA-Z][a-zA-Z0-9_]*))?/i);
    const detectedAlias = fromMatch ? (fromMatch[2] || null) : null;
    
    if (detectedAlias && 
        !["where", "join", "left", "inner", "on", "group", "order", "limit"].includes(detectedAlias.toLowerCase())) {
      clause = clause.replace(/main\./g, `${detectedAlias}.`);
    } else {
      // If no alias, remove the 'main.' prefix
      clause = clause.replace(/main\./g, "");
    }

    // Handle Kertas Kerja tables which use 'kode_kanwil' instead of 'kdkanwil'
    // These tables don't have a 'kdkppn' column, so KPPN users must fall back
    // to their parent kanwil's 'kode_kanwil' filter.
    const isKertasKerja = rawSql.includes("data_bgn.") || rawSql.includes("permasalahan") || rawSql.includes("indikator_");
    if (isKertasKerja) {
      clause = clause.replace(/\bkdkanwil\b/g, "kode_kanwil");

      // KPPN users: replace kdkppn filter with parent kanwil filter (kode_kanwil)
      if (user?.role === "kppn" && user?.kdkanwil) {
        const safeKanwil = String(user.kdkanwil).replace(/'/g, "''");
        const alias = detectedAlias && ![
          "where", "join", "left", "inner", "on", "group", "order", "limit"
        ].includes(detectedAlias.toLowerCase()) ? `${detectedAlias}.` : "";
        clause = `${alias}kode_kanwil = '${safeKanwil}'`;
      }
    }

    // pa_realisasi* tables can use quoted uppercase identifiers in PostgreSQL.
    // Ensure RBAC clause is compatible when attached after SQL optimization.
    const isPaRealisasi = /\bfrom\s+[^\s;]*pa_realisasi[^\s;]*/i.test(rawSql);
    if (isPaRealisasi) {
      clause = clause.replace(
        /\b([a-zA-Z_][a-zA-Z0-9_]*)\.([a-zA-Z_][a-zA-Z0-9_]*)\b/g,
        (_m: string, alias: string, column: string) => `${alias}."${column.toUpperCase()}"`,
      );
      clause = clause.replace(
        /\b(kdkanwil|kdkppn)\b/gi,
        (column: string) => `"${column.toUpperCase()}"`,
      );
    }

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
