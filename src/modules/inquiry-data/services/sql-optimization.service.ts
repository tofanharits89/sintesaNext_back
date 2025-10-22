import logger from "../../../config/logger.js";
import { MySqlToPostgresStrategy } from "../strategies/mysql-to-postgres.strategy.js";
import { GroupByFixerStrategy } from "../strategies/group-by-fixer.strategy.js";

/**
 * SQL Optimization Service
 * Orchestrates SQL optimization strategies for PostgreSQL
 */

export class SqlOptimizationService {
  private mysqlToPostgresStrategy: MySqlToPostgresStrategy;
  private groupByFixerStrategy: GroupByFixerStrategy;

  constructor() {
    this.mysqlToPostgresStrategy = new MySqlToPostgresStrategy();
    this.groupByFixerStrategy = new GroupByFixerStrategy();
  }

  /**
   * Optimize query for PostgreSQL
   */
  optimizeForPostgreSQL(rawSql: string): string {
    const lowerSql = rawSql.toLowerCase();

    // Apply MySQL to PostgreSQL conversions
    let optimizedSql = this.mysqlToPostgresStrategy.convert(rawSql);

    // Add PostgreSQL-specific optimizations for large datasets
    if (lowerSql.includes("group by") && lowerSql.includes("order by")) {
      optimizedSql = optimizedSql.replace(/GROUP BY (.+?) ORDER BY/gi, "GROUP BY $1 ORDER BY");
    }

    // Auto-fix PostgreSQL GROUP BY compliance
    optimizedSql = this.groupByFixerStrategy.fixPostgreSQLGroupBy(optimizedSql);

    return optimizedSql;
  }

  /**
   * Strip trailing ORDER BY clause (for count subqueries)
   */
  stripTrailingOrderBy(sql: string): string {
    const pattern = /(order\s+by[\s\S]*?)(?=$)/i;
    const m = sql.match(pattern);
    if (!m) return sql;
    
    const orderIdx = (m as any).index ?? -1;
    if (orderIdx >= 0) {
      return sql.slice(0, orderIdx).trim();
    }
    return sql;
  }
}
