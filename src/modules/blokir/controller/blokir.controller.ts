import { Request, Response } from "express";
import { QueryTypes } from "sequelize";
import sequelize from '../../../config/sequelizeMonev.js';
import BlokirPerjadinSatker from '../../../models/Blokir.js';
import {
  extractColumnName,
  isAggregateFunction,
  isLiteralValue,
  splitTopLevel,
} from "../../inquiry-data/utils/sql-analyzer.util.js";
import {
  BlokirMonitoringResponse,
  BlokirSatkerMonitoringResponse,
  EditDispenBlokirPayload,
  EditDispenBlokirResponse,
} from '../type/blokir.type.js';

const normalizeSqlColumn = (value: string): string =>
  value.replace(/['"`]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

const groupByContains = (groupByColumns: string[], candidate: string): boolean => {
  const normalizedCandidate = normalizeSqlColumn(candidate);
  return groupByColumns.some(
    (groupByColumn) => normalizeSqlColumn(groupByColumn) === normalizedCandidate,
  );
};

const extractNonAggregateColumns = (section: string): string[] => {
  const columns: string[] = [];

  for (const rawPart of splitTopLevel(section)) {
    const part = rawPart.trim();
    if (!part) continue;

    let expression = part;
    const asMatch = part.match(/\s+AS\s+([^\s,]+)$/i);
    if (asMatch && typeof asMatch.index === "number") {
      expression = part.slice(0, asMatch.index).trim();
    }

    if (isAggregateFunction(expression) || isLiteralValue(expression)) {
      continue;
    }

    const column = extractColumnName(expression) ?? expression;
    if (!columns.some((existing) => normalizeSqlColumn(existing) === normalizeSqlColumn(column))) {
      columns.push(column);
    }
  }

  return columns;
};

const fixBlokirQuery = (sql: string): string => {
  let fixedSql = sql;

  // Status should be derived from the grouped total, not the raw row value.
  fixedSql = fixedSql.replace(
    /CASE\s+WHEN\s+a\.total\s*<=\s*'0'\s+THEN\s+'Belum Revisi'\s+WHEN\s+a\.total\s*>\s*'0'\s+THEN\s+'Sudah Revisi'\s+END/gi,
    "CASE WHEN SUM(a.total) <= 0 THEN 'Belum Revisi' WHEN SUM(a.total) > 0 THEN 'Sudah Revisi' END",
  );

  const groupByMatch = fixedSql.match(/GROUP BY\s+([\s\S]*?)(?=\s+ORDER BY|\s+LIMIT|\s+HAVING|$)/i);
  if (!groupByMatch) {
    return fixedSql;
  }

  const selectMatch = fixedSql.match(/SELECT\s+([\s\S]*?)\s+FROM\s+/i);
  if (!selectMatch) {
    return fixedSql;
  }

  const groupByColumns = splitTopLevel(groupByMatch[1]);
  const missingColumns: string[] = [];

  const addMissingColumns = (columns: string[]) => {
    for (const column of columns) {
      if (
        !groupByContains(groupByColumns, column)
        && !missingColumns.some((existing) => normalizeSqlColumn(existing) === normalizeSqlColumn(column))
      ) {
        missingColumns.push(column);
      }
    }
  };

  addMissingColumns(extractNonAggregateColumns(selectMatch[1]));

  const orderByMatch = fixedSql.match(/ORDER BY\s+([\s\S]*?)(?=\s+LIMIT|\s+OFFSET|$)/i);
  if (orderByMatch) {
    const orderByColumns = splitTopLevel(orderByMatch[1]).map((part) =>
      part.replace(/\s+(ASC|DESC)\b/gi, "").trim(),
    );
    addMissingColumns(orderByColumns);
  }

  if (missingColumns.length === 0) {
    return fixedSql;
  }

  const newGroupBy = `GROUP BY ${groupByMatch[1].trim()}, ${missingColumns.join(", ")}`;
  return fixedSql.replace(/GROUP BY\s+[\s\S]*?(?=\s+ORDER BY|\s+LIMIT|\s+HAVING|$)/i, newGroupBy);
};

const stripOrderByClause = (sql: string): string =>
  sql.replace(/\s+ORDER BY\s+[\s\S]*?(?=\s+LIMIT|\s+OFFSET|$)/i, "");

/**
 * Tayangkan Monitoring Blokir dengan pagination
 * Menerima query terenkripsi dan menjalankan query dinamis
 */
export const tayangMonitoringBlokir = async (req: Request, res: Response) => {
  try {
    const queryParams = (req.params.queryParams || req.query.queryParams) as string;
    const limit = parseInt(req.query.limit as string) || 50;
    const page = parseInt(req.query.page as string) || 0;
    const offset = page * limit;
    const username = req.query.user as string;

    if (!queryParams) {
      return res.status(400).json({
        error: "queryParams is required",
      });
    }

    // Decrypt query params (decode base64)
    let decryptedData = Buffer.from(queryParams, "base64").toString("utf-8").replace(/"/g, "");

    console.log("Decrypted Data:", decryptedData);

    decryptedData = fixBlokirQuery(decryptedData);

    console.log("Fixed Query:", decryptedData);

    const resultsQuery = `${decryptedData} LIMIT :limit OFFSET :offset`;
    const countableQuery = stripOrderByClause(decryptedData);
    const totalCountQuery = `SELECT COUNT(*) AS totalCount FROM (${countableQuery}) AS totalCountSubquery`;

    const totalDataQuery = `
            SELECT 
                SUM(target_blokir) AS totalTargetBlokir, 
                SUM(dispensasi_blokir) AS totalDispenBlokir,
                SUM(sudah_blokir) AS totalNilaiBlokir, 
                SUM(sisa) AS totalSisaBlokir 
            FROM (${countableQuery}) AS totalDataSubquery
        `;

    const [results, totalCountResult, totalDataResult] = await Promise.all([
      sequelize.query(resultsQuery, {
        type: QueryTypes.SELECT,
        replacements: { limit, offset },
      }),
      sequelize.query(totalCountQuery, {
        type: QueryTypes.SELECT,
      }),
      sequelize.query(totalDataQuery, {
        type: QueryTypes.SELECT,
      }),
    ]);

    const totalCount = (totalCountResult[0] as any)?.totalCount ?? 0;
    const totalTargetBlokir = (totalDataResult[0] as any)?.totalTargetBlokir ?? 0;
    const totalDispenBlokir = (totalDataResult[0] as any)?.totalDispenBlokir ?? 0;
    const totalNilaiBlokir = (totalDataResult[0] as any)?.totalNilaiBlokir ?? 0;
    const totalSisaBlokir = (totalDataResult[0] as any)?.totalSisaBlokir ?? 0;

    const response: BlokirMonitoringResponse = {
      result: results,
      page: page,
      limit: limit,
      totalPages: Math.ceil(totalCount / limit),
      totalRows: totalCount,
      totalTargetBlokir,
      totalDispenBlokir,
      totalNilaiBlokir,
      totalSisaBlokir,
    };

    return res.json(response);
  } catch (error: any) {
    console.error("Error executing tayangMonitoringBlokir:", error);
    return res.status(500).json({
      error: error.original?.sqlMessage || error.message || "Internal Server Error",
    });
  }
};

/**
 * Tayangkan Monitoring Blokir Satker dengan pagination
 * Menerima query terenkripsi dan menjalankan query dinamis untuk detail satker
 */
export const tayangMonitoringBlokirSatker = async (req: Request, res: Response) => {
  try {
    const queryParams = (req.params.queryParams || req.query.queryParams) as string;
    const limit = parseInt(req.query.limit as string) || 50;
    const page = parseInt(req.query.page as string) || 0;
    const offset = page * limit;
    const username = req.query.user as string;

    if (!queryParams) {
      return res.status(400).json({
        error: "queryParams is required",
      });
    }

    let decryptedData = Buffer.from(queryParams, "base64").toString("utf-8").replace(/"/g, "");

    console.log("Decrypted Data:", decryptedData);

    decryptedData = fixBlokirQuery(decryptedData);

    console.log("Fixed Query:", decryptedData);

    const resultsQuery = `${decryptedData} LIMIT :limit OFFSET :offset`;
    const countableQuery = stripOrderByClause(decryptedData);
    const totalCountQuery = `SELECT COUNT(*) AS totalCount FROM (${countableQuery}) AS totalCountSubquery`;

    const [results, totalCountResult] = await Promise.all([
      sequelize.query(resultsQuery, {
        type: QueryTypes.SELECT,
        replacements: { limit, offset },
      }),
      sequelize.query(totalCountQuery, {
        type: QueryTypes.SELECT,
      }),
    ]);

    const totalCount = (totalCountResult[0] as any)?.totalCount ?? 0;

    const response: BlokirSatkerMonitoringResponse = {
      result: results,
      page: page,
      limit: limit,
      totalPages: Math.ceil(totalCount / limit),
      totalRows: totalCount,
    };

    return res.json(response);
  } catch (error: any) {
    console.error("Error executing tayangMonitoringBlokirSatker:", error);
    return res.status(500).json({
      error: error.original?.sqlMessage || error.message || "Internal Server Error",
    });
  }
};

/**
 * Edit Dispensasi Blokir
 * Update nilai dispensasi_blokir berdasarkan ID
 */
export const editDispenBlokir = async (req: Request, res: Response) => {
  try {
    const { id, dispensasi_blokir } = req.body as EditDispenBlokirPayload;

    // Validasi input
    if (!id || dispensasi_blokir === undefined) {
      return res.status(400).json({
        success: false,
        message: "ID and dispensasi_blokir are required.",
      });
    }

    // Update kolom dispensasi_blokir di tabel laporan_2023.target_blokir_perjadin
    const updateResult = await sequelize.query(
      `UPDATE laporan_2023.target_blokir_perjadin 
             SET dispensasi_blokir = :dispensasi_blokir 
             WHERE id = :id`,
      {
        replacements: { id, dispensasi_blokir },
        type: QueryTypes.UPDATE,
      },
    );

    // Check if any rows were updated
    if (!updateResult || updateResult[1] === 0) {
      return res.status(404).json({
        success: false,
        message: "No record found with the given ID.",
      });
    }

    const response: EditDispenBlokirResponse = {
      success: true,
      message: "Data updated successfully.",
    };

    return res.status(200).json(response);
  } catch (error: any) {
    console.error("Error updating dispensasi_blokir:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
      data: {
        error: error.original?.sqlMessage || error.message,
      },
    });
  }
};
