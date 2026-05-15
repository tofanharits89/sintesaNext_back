import logger from "../../../config/logger.js";

/**
 * MySQL to PostgreSQL Conversion Strategy
 * Converts MySQL-specific syntax to PostgreSQL equivalents
 */

export class MySqlToPostgresStrategy {
  /**
   * SP2D/pa_realisasi tables in PostgreSQL can expose quoted uppercase column names.
   * Rewrite `main.kddept` style references into `main."KDDEPT"` for compatibility.
   */
  private normalizePaRealisasiMainColumns(sql: string): string {
    const isPaRealisasiQuery = /\bfrom\s+[^\s;]*pa_realisasi[^\s;]*/i.test(sql);
    if (!isPaRealisasiQuery) return sql;

    return sql.replace(/\bmain\.([a-zA-Z_][a-zA-Z0-9_]*)\b/g, (_match, column: string) => {
      return `main."${column.toUpperCase()}"`;
    });
  }

  /**
   * Convert MySQL functions to PostgreSQL equivalents
   */
  convertFunctions(sql: string): string {
    let optimizedSql = sql;

    // Log conversions for debugging
    const hasConvert = /CONVERT\s*\(/i.test(optimizedSql);
    if (hasConvert) {
      logger.info("Found CONVERT function to convert");
    }

    optimizedSql = optimizedSql
      .replace(/IFNULL\(/gi, "COALESCE(")
      .replace(/NOW\(\)/gi, "CURRENT_TIMESTAMP")
      .replace(/DATE_FORMAT\(([^,]+),\s*'([^']+)'\)/gi, "TO_CHAR($1, $2)")
      .replace(/GROUP_CONCAT\(/gi, "STRING_AGG(")
      .replace(/LIMIT\s+(\d+)\s*,\s*(\d+)/gi, "LIMIT $2 OFFSET $1")
      // Handle CONVERT(data_type, expression) MySQL syntax → CAST(expression AS data_type)
      .replace(/CONVERT\s*\(\s*([^,]+)\s*,\s*([^)]+)\s*\)/gi, (match, expr, type) => {
        logger.info(`Converting: ${match} to CAST(${expr} AS ${type})`);
        return `CAST(${expr} AS ${type})`;
      });

    if (hasConvert) {
      logger.info(`SQL after CONVERT conversion: ${optimizedSql.substring(0, 300)}...`);
    }

    return optimizedSql;
  }

  /**
   * Convert MySQL data types to PostgreSQL equivalents
   */
  convertDataTypes(sql: string): string {
    return sql
      .replace(/AS\s+SIGNED/gi, () => {
        logger.info("Converting SIGNED to bigint (for large numbers)");
        return "AS bigint";
      })
      .replace(/AS\s*UNSIGNED/gi, "AS bigint")
      .replace(/AS\s*DECIMAL/gi, "AS numeric")
      .replace(/AS\s*VARCHAR/gi, "AS varchar");
  }

  /**
   * Apply all MySQL to PostgreSQL conversions
   */
  convert(sql: string): string {
    let result = this.convertFunctions(sql);
    result = this.convertDataTypes(result);
    result = this.normalizePaRealisasiMainColumns(result);
    return result;
  }
}
