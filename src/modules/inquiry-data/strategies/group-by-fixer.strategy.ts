import logger from "../../../config/logger.js";
import { isAggregateFunction, isLiteralValue, extractColumnName, splitTopLevel } from "../utils/sql-analyzer.util.js";

/**
 * GROUP BY Fixer Strategy
 * Auto-fixes PostgreSQL GROUP BY compliance by ensuring all non-aggregated SELECT columns are in GROUP BY
 */

export class GroupByFixerStrategy {
  /**
   * Fix PostgreSQL GROUP BY compliance
   */
  fixPostgreSQLGroupBy(sql: string): string {
    const lowerSql = sql.toLowerCase();

    // Skip if no GROUP BY present
    if (!lowerSql.includes("group by")) {
      return sql;
    }

    try {
      // Extract SELECT part - handle multiline queries
      const selectMatch = sql.match(/SELECT\s+([\s\S]*?)\s+FROM\s+/i);
      if (!selectMatch) {
        logger.warn("Could not parse SELECT clause for GROUP BY fix");
        return sql;
      }

      const selectPart = selectMatch[1];
      logger.debug(`SELECT part parsed: ${selectPart.substring(0, 200)}...`);
      const selectColumns: string[] = [];

      // Parse SELECT columns with parentheses-aware splitting
      const columnsRaw = splitTopLevel(selectPart);

      for (const col of columnsRaw) {
        // Extract alias via "AS alias" at end
        let alias: string | null = null;
        let columnExpr = col;
        const asMatch = col.match(/\s+AS\s+([^\s,]+)$/i);
        if (asMatch && typeof asMatch.index === "number") {
          alias = asMatch[1].trim();
          columnExpr = col.slice(0, asMatch.index).trim();
        }

        // Skip aggregate functions and literal values
        if (!isAggregateFunction(columnExpr) && !isLiteralValue(columnExpr)) {
          let finalColumnName: string | null = extractColumnName(columnExpr);

          if (!finalColumnName) {
            finalColumnName = columnExpr.trim();
          }

          if (finalColumnName) {
            if (!selectColumns.includes(finalColumnName)) {
              selectColumns.push(finalColumnName);
            }
          }
        }
      }

      // Extract existing GROUP BY columns
      const groupByMatch = sql.match(
        /GROUP\s+BY\s+([\s\S]*?)(?=\s+ORDER\s+BY|\s+LIMIT|\s+HAVING|$)/i,
      );
      if (!groupByMatch) {
        logger.warn("Could not parse GROUP BY clause");
        return sql;
      }

      const groupBySection = groupByMatch[1];
      const existingGroupBy = splitTopLevel(groupBySection);

      logger.debug(`Detected SELECT columns: ${JSON.stringify(selectColumns)}`);
      logger.debug(`Existing GROUP BY columns: ${JSON.stringify(existingGroupBy)}`);

      // Find missing columns with improved matching logic
      const missingColumns = selectColumns.filter((col) => {
        if (!col) return false;

        const normalize = (s: string) => s.replace(/['"`]/g, "").replace(/\s+/g, " ").trim();
        const lastPart = (s: string) => normalize(s).split(".").pop() as string;

        const colClean = normalize(col);
        const colLast = lastPart(colClean);

        // Check if column is already in GROUP BY
        const alreadyExists = existingGroupBy.some((existing) => {
          const existingClean = normalize(existing);
          const existingLast = lastPart(existingClean);

          if (existingClean === colClean) return true;
          if (existingLast && colLast && existingLast === colLast) return true;

          return false;
        });

        return !alreadyExists;
      });

      logger.debug(`Missing columns to add: ${JSON.stringify(missingColumns)}`);

      // Filter out aggregate function aliases from GROUP BY
      const nonAggregateColumns = missingColumns.filter((col) => {
        const isAggregate = isAggregateFunction(col);
        if (isAggregate) {
          logger.debug(`Skipping aggregate function in GROUP BY: ${col}`);
        }
        return !isAggregate;
      });

      logger.debug(`Non-aggregate columns to add: ${JSON.stringify(nonAggregateColumns)}`);

      if (nonAggregateColumns.length > 0) {
        const newGroupBy = `${groupByMatch[1]}, ${nonAggregateColumns.join(", ")}`;
        logger.info(
          `Adding missing non-aggregate columns to GROUP BY: ${nonAggregateColumns.join(", ")}`,
        );
        return sql.replace(
          /GROUP\s+BY\s+([^,]+(?:\s*,\s*[^,]+)*?)(?=\s+ORDER\s+BY|\s+LIMIT|\s+HAVING|$)/i,
          `GROUP BY ${newGroupBy}`,
        );
      } else {
        logger.info(`No non-aggregate columns detected for GROUP BY fix`);
      }
    } catch (error) {
      logger.warn("Failed to auto-fix GROUP BY clause", {
        error: error instanceof Error ? error.message : String(error),
      });
    }

    return sql;
  }
}
