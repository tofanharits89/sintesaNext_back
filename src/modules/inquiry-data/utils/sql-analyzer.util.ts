/**
 * SQL Analysis Utilities
 * Helper functions for analyzing SQL queries
 */

/**
 * Check if expression is an aggregate function
 */
export function isAggregateFunction(expr: string): boolean {
  const aggregateFunctions = ["SUM", "COUNT", "AVG", "MIN", "MAX", "ROUND", "CAST", "COALESCE"];
  const upperExpr = expr.toUpperCase();

  // Check for actual aggregate functions
  const hasAggregateFunc = aggregateFunctions.some((func) => upperExpr.includes(func + "("));
  if (hasAggregateFunc) return true;

  // Check for common aggregate function result patterns (aliases)
  const aggregatePatterns = [
    /.*PAGU.*$/i,
    /.*REALISASI.*$/i,
    /.*TOTAL.*$/i,
    /.*SUM.*$/i,
    /.*COUNT.*$/i,
    /.*AVG.*$/i,
    /.*MAX.*$/i,
    /.*MIN.*$/i,
    /.*ROUND.*$/i,
    /.*KONTRAK.*$/i,
    /.*OUTPUT.*$/i,
    /.*BLOKIR.*$/i,
    /^_[A-Z_]+$/i,
    /^(jan|feb|mar|apr|mei|jun|jul|ags|sep|okt|nov|des)$/i,
    /rjan|rfeb|rmar|rapr|rmei|rjun|rjul|rags|rsep|rokt$/i,
  ];

  return aggregatePatterns.some((pattern) => pattern.test(expr));
}

/**
 * Check if expression is a literal value
 */
export function isLiteralValue(expr: string): boolean {
  return (
    /^['"`]/.test(expr.trim()) || // String literal
    /^\d+(\.\d+)?$/.test(expr.trim())
  ); // Numeric literal
}

/**
 * Extract column name from expression
 */
export function extractColumnName(expr: string): string | null {
  // Handle simple column references: table.column or column
  const simpleMatch = expr.match(/([a-zA-Z_][a-zA-Z0-9_]*(?:\.[a-zA-Z_][a-zA-Z0-9_]*)?)(?:\s|$)/);
  if (simpleMatch) {
    return simpleMatch[1].trim();
  }

  // Handle CAST expressions
  const castMatch = expr.match(/CAST\s*\(\s*([^,\s]+)\s+AS\s+[^)]+\s*\)/i);
  if (castMatch) {
    return extractColumnName(castMatch[1]);
  }

  // Handle function calls - return null since they're not simple columns
  if (expr.includes("(")) {
    return null;
  }

  return expr.trim();
}

/**
 * Check if column should be summed for grand totals
 */
export function isSummableColumn(column: unknown): boolean {
  if (!column) return false;
  const summables = new Set([
    "PAGU_APBN",
    "PAGU_DIPA",
    "PAGU",
    "REALISASI",
    "BLOKIR",
    "JAN",
    "FEB",
    "MAR",
    "APR",
    "MEI",
    "JUN",
    "JUL",
    "AGS",
    "SEP",
    "OKT",
    "NOV",
    "DES",
  ]);
  const upper = String(column).toUpperCase();
  return (
    summables.has(upper) ||
    upper.startsWith("RENCANA_") ||
    upper.startsWith("REALISASI_") ||
    upper.startsWith("RENC") ||
    upper.startsWith("REAL") ||
    upper === "TOTAL_RENCANA" ||
    upper === "TOTAL_REALISASI"
  );
}

/**
 * Split string by top-level commas (outside parentheses and quotes)
 */
export function splitTopLevel(s: string): string[] {
  const out: string[] = [];
  let buf = "";
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      buf += ch;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      buf += ch;
      continue;
    }
    if (!inSingle && !inDouble) {
      if (ch === "(") depth++;
      else if (ch === ")") depth = Math.max(0, depth - 1);
      else if (ch === "," && depth === 0) {
        if (buf.trim()) out.push(buf.trim());
        buf = "";
        continue;
      }
    }
    buf += ch;
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}
