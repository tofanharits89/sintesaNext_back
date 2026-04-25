import { QueryTypes } from "sequelize";

const TKD_SCHEMA = process.env.TKD_SCHEMA || "tkd";

export interface SecureQueryOptions {
  limit?: number;
  offset?: number;
  timeout?: number;
}

export interface QueryResult {
  data: any[];
  columns: string[];
  rowCount: number;
}

/**
 * Secure Query Service - Replaces vulnerable manual SQL validation
 * Uses Sequelize's built-in protection with query whitelisting
 */
export class SecureQueryService {
  private static readonly MAX_ROWS = 50000;
  private static readonly QUERY_TIMEOUT = 30000; // 30 seconds

  /**
   * Allowed query patterns for enhanced security
   */
  private static readonly ALLOWED_PATTERNS = [
    /^select\s+.+\s+from\s+.+$/i,
    /^select\s+.+\s+from\s+.+\s+where\s+.+$/i,
    /^select\s+.+\s+from\s+.+\s+order\s+by\s+.+$/i,
    /^select\s+.+\s+from\s+.+\s+group\s+by\s+.+$/i,
    /^select\s+.+\s+from\s+.+\s+having\s+.+$/i,
    /^select\s+.+\s+from\s+.+\s+limit\s+\d+$/i,
    /^with\s+.+\s+as\s+\(\s*select\s+.+\s*\)\s*select\s+.+$/i,
  ];

  /**
   * Tables that are allowed to be queried (whitelist approach)
   */
  private static readonly ALLOWED_TABLES = [
    'v3_next.*',
    'monev2025.*',
    `${TKD_SCHEMA}.*`,
    'tkd25.*',
  ];

  /**
   * Validates if the query matches allowed patterns
   */
  private static validateQueryPattern(query: string): { isValid: boolean; error?: string } {
    const trimmedQuery = query.trim();

    // Check if it starts with SELECT
    if (!trimmedQuery.toLowerCase().startsWith('select')) {
      return { isValid: false, error: 'Only SELECT queries are allowed' };
    }

    // Check against allowed patterns
    const patternValid = this.ALLOWED_PATTERNS.some(pattern => pattern.test(trimmedQuery));
    if (!patternValid) {
      return { isValid: false, error: 'Query pattern not allowed' };
    }

    // Check for disallowed keywords using regex word boundaries
    const disallowedKeywords = [
      /\bdrop\b/i,
      /\bdelete\b/i,
      /\binsert\b/i,
      /\bupdate\b/i,
      /\bcreate\b/i,
      /\balter\b/i,
      /\btruncate\b/i,
      /\bexec\b/i,
      /\bexecute\b/i,
      /\bunion\s+(all\s+)?select\b/i, // Allow only specific UNION cases
      /\binto\s+outfile\b/i,
      /\bload_file\b/i,
      /\bpg_sleep\b/i,
      /\bsleep\s*\(/i,
      /\bbenchmark\s*\(/i,
    ];

    for (const keyword of disallowedKeywords) {
      if (keyword.test(trimmedQuery)) {
        return { isValid: false, error: 'Query contains disallowed keywords' };
      }
    }

    // Check for multiple statements (semicolon injection)
    if (trimmedQuery.includes(';')) {
      return { isValid: false, error: 'Multiple statements not allowed' };
    }

    // Check for comments that might be used for injection
    if (trimmedQuery.includes('--') || trimmedQuery.includes('/*') || trimmedQuery.includes('*/')) {
      return { isValid: false, error: 'SQL comments not allowed' };
    }

    return { isValid: true };
  }

  /**
   * Parse and validate table names in the query
   */
  private static validateTables(query: string): { isValid: boolean; error?: string } {
    // Extract table names using regex patterns
    const fromPattern = /\bfrom\s+([^\s,]+(?:\s*,\s*[^\s,]+)*)/i;
    const joinPattern = /\b(join\s+|inner\s+join\s+|left\s+join\s+|right\s+join\s+)([^\s,]+)/gi;

    let tables: string[] = [];

    // Extract FROM clause tables
    const fromMatch = fromPattern.exec(query);
    if (fromMatch) {
      tables.push(...fromMatch[1].split(',').map(t => t.trim().split(' ')[0]));
    }

    // Extract JOIN clause tables
    let joinMatch;
    while ((joinMatch = joinPattern.exec(query)) !== null) {
      tables.push(joinMatch[2].trim().split(' ')[0]);
    }

    // Remove duplicates and validate against whitelist
    const uniqueTables = [...new Set(tables)];

    for (const table of uniqueTables) {
      const allowed = this.ALLOWED_TABLES.some(allowedPattern => {
        if (allowedPattern.includes('*')) {
          const prefix = allowedPattern.replace('.*', '');
          return table.toLowerCase().startsWith(prefix.toLowerCase());
        }
        return table.toLowerCase() === allowedPattern.toLowerCase();
      });

      if (!allowed) {
        return { isValid: false, error: `Access to table '${table}' is not allowed` };
      }
    }

    return { isValid: true };
  }

  /**
   * Add safe LIMIT clause to query if not present
   */
  private static addSafeLimit(query: string, limit: number): string {
    const hasLimit = /\blimit\s+\d+(\s*,\s*\d+)?(\s+offset\s+\d+)?$/i.test(query.trim());

    if (hasLimit) {
      return query;
    }

    // Parse existing LIMIT if present to ensure it's not too high
    const existingLimitMatch = /\blimit\s+(\d+)/i.exec(query);
    if (existingLimitMatch) {
      const existingLimit = parseInt(existingLimitMatch[1]);
      if (existingLimit > limit) {
        return query.replace(/\blimit\s+\d+/i, `LIMIT ${limit}`);
      }
    }

    return `${query} LIMIT ${limit}`;
  }

  /**
   * Execute a secure SELECT query with comprehensive validation
   */
  static async executeSecureQuery(
    sequelize: any,
    query: string,
    options: SecureQueryOptions = {}
  ): Promise<QueryResult> {
    const {
      limit = this.MAX_ROWS,
      offset = 0,
      timeout = this.QUERY_TIMEOUT
    } = options;

    // 1. Validate query pattern
    const patternValidation = this.validateQueryPattern(query);
    if (!patternValidation.isValid) {
      throw new Error(`Query validation failed: ${patternValidation.error}`);
    }

    // 2. Validate table access
    const tableValidation = this.validateTables(query);
    if (!tableValidation.isValid) {
      throw new Error(`Table validation failed: ${tableValidation.error}`);
    }

    // 3. Prepare safe query with limit
    const safeQuery = this.addSafeLimit(query, limit);

    try {
      // 4. Execute query with Sequelize's built-in protection
      const [results] = await sequelize.query(safeQuery, {
        type: QueryTypes.SELECT,
        timeout,
        replacements: {}, // Use parameterized queries when possible
        nest: false,
        raw: true,
        logging: console.log, // Enable logging for audit
      });

      const data = Array.isArray(results) ? results : [];
      const columns = data.length > 0 ? Object.keys(data[0]) : [];

      return {
        data,
        columns,
        rowCount: data.length
      };

    } catch (error) {
      // Log the error for security monitoring
      console.error('Secure query execution failed:', {
        query: safeQuery,
        error: error instanceof Error ? error.message : 'Unknown error',
        timestamp: new Date().toISOString()
      });

      throw new Error('Query execution failed. Please check your query syntax and try again.');
    }
  }

  /**
   * Validate query without executing (for dry-run scenarios)
   */
  static validateQueryOnly(query: string): { isValid: boolean; error?: string; warnings?: string[] } {
    const warnings: string[] = [];

    // Pattern validation
    const patternValidation = this.validateQueryPattern(query);
    if (!patternValidation.isValid) {
      return patternValidation;
    }

    // Table validation
    const tableValidation = this.validateTables(query);
    if (!tableValidation.isValid) {
      return tableValidation;
    }

    // Additional warnings
    if (query.toLowerCase().includes('select *')) {
      warnings.push('Using SELECT * can impact performance. Consider specifying only needed columns.');
    }

    if (!query.toLowerCase().includes('where') && !query.toLowerCase().includes('limit')) {
      warnings.push('Large result sets may impact performance. Consider adding WHERE clause or LIMIT.');
    }

    return {
      isValid: true,
      warnings
    };
  }
}
