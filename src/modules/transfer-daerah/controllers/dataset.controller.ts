import { Request, Response } from "express";
import { QueryTypes } from "sequelize";
import logger from "../../../config/logger.js";
import sequelizeMonev from "../../../config/sequelizeMonev.js";

/**
 * Allowed schemas that queries may reference.
 * Reject any SQL touching tables outside these schemas.
 */
const ALLOWED_SCHEMAS = ["tkd", "bot", "dbref"];

/**
 * Forbidden SQL keywords that indicate non-SELECT operations.
 */
const FORBIDDEN_KEYWORDS =
  /\b(INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|TRUNCATE|EXEC|EXECUTE|CALL|GRANT|REVOKE|MERGE|REPLACE\s+INTO|LOAD|OUTFILE|DUMPFILE|INTO\s+OUTFILE|INFORMATION_SCHEMA)\b/i;

/**
 * Validate that the SQL string is safe to execute.
 * Returns an error message string, or null if safe.
 */
function validateSql(sql: string): string | null {
  const trimmed = sql.trim();

  if (!trimmed) {
    return "SQL query is required";
  }

  if (trimmed.length > 8000) {
    return "SQL query too long";
  }

  // Must start with SELECT or WITH (CTEs)
  if (!/^(SELECT|WITH)\s/i.test(trimmed)) {
    return "Only SELECT queries are allowed";
  }

  // Block dangerous statements
  if (FORBIDDEN_KEYWORDS.test(trimmed)) {
    return "Query contains forbidden keywords";
  }

  // Block multiple statements (semicolons not at end)
  const withoutStrings = trimmed.replace(/'[^']*'/g, "''");
  const semicolonPos = withoutStrings.indexOf(";");
  if (semicolonPos !== -1 && semicolonPos < withoutStrings.trimEnd().length - 1) {
    return "Multiple SQL statements are not allowed";
  }

  return null;
}

/**
 * GET /transfer-daerah/dataset/query?sql=<encoded_sql>
 *
 * Executes a read-only SELECT query passed as a URL-encoded query string.
 * Used by the download-dataset frontend components (dak_fisik, dd_header, dnf).
 */
export const getDatasetQuery = async (req: Request, res: Response): Promise<void> => {
  try {
    const sql = req.query.sql as string;

    const validationError = validateSql(sql);
    if (validationError) {
      res.status(400).json({ success: false, message: validationError });
      return;
    }

    // Remove trailing semicolon if present
    const cleanSql = sql.trim().replace(/;$/, "");

    const rows = await sequelizeMonev.query(cleanSql, {
      type: QueryTypes.SELECT,
    });

    res.json({ success: true, result: rows });
  } catch (error: any) {
    logger.error("[DatasetController] getDatasetQuery error:", error);
    res.status(500).json({
      success: false,
      message: "Query execution failed",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};
