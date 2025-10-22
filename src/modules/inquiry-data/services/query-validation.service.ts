import type { ValidationResult } from "../types/index.js";

/**
 * Query Validation Service
 * Validates SQL queries for security and syntax
 */

export class QueryValidationService {
  /**
   * Validate a SQL query (basic validation)
   * @param query SQL query string
   * @returns Validation result
   */
  validateQuery(query: unknown): ValidationResult {
    const s = (String(query) || "").toLowerCase().trim();
    if (!s.startsWith("select")) {
      return { isValid: false, error: "Only SELECT queries are allowed" };
    }
    const blocked = [
      " drop ",
      " delete ",
      " insert ",
      " update ",
      " alter ",
      " create ",
      " truncate ",
      " into outfile ",
      " load_file ",
      " information_schema ",
      " performance_schema ",
    ];
    const padded = ` ${s} `;
    for (const k of blocked) {
      if (padded.includes(k)) return { isValid: false, error: "Query contains disallowed keywords" };
    }
    return { isValid: true };
  }

  /**
   * Validate a PostgreSQL-specific query
   * @param query SQL query string
   * @returns Validation result
   */
  validatePostgreSQLQuery(query: string): ValidationResult {
    const blocked = [
      " drop ",
      " delete ",
      " insert ",
      " update ",
      " alter ",
      " create ",
      " truncate ",
      " into outfile ",
      " load_file ",
      " information_schema ",
      " performance_schema ",
      " pg_catalog ",
      " pg_toast ",
    ];

    const padded = ` ${query.toLowerCase()} `;
    for (const keyword of blocked) {
      if (padded.includes(keyword)) {
        return { isValid: false, error: `Query contains disallowed keyword: ${keyword.trim()}` };
      }
    }

    // Check for PostgreSQL-specific syntax that might be problematic
    if (query.includes("::regclass") || query.includes("pg_")) {
      return { isValid: false, error: "System catalog access not allowed" };
    }

    return { isValid: true };
  }

  /**
   * Check if SQL has a LIMIT clause
   * @param sql SQL query string
   * @returns True if LIMIT clause exists
   */
  hasLimitClause(sql: string): boolean {
    return /\blimit\b/i.test(sql);
  }
}
