import { Request, Response } from "express";
import { QueryTypes } from "sequelize";
import sequelize from '../../../config/sequelizeMonev.js';
import BlokirPerjadinSatker from '../../../models/Blokir.js';
import {
  BlokirMonitoringResponse,
  BlokirSatkerMonitoringResponse,
  EditDispenBlokirPayload,
  EditDispenBlokirResponse,
} from '../type/blokir.type.js';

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

    // Fix PostgreSQL GROUP BY issue: add non-aggregated columns to GROUP BY
    // Extract and fix GROUP BY clause with proper spacing
    const groupByRegex = /GROUP BY\s+(.+?)(?=\s+ORDER BY|\s*$)/i;
    const groupByMatch = decryptedData.match(groupByRegex);

    if (groupByMatch) {
      const currentGroupBy = groupByMatch[1].trim();
      const columnsToAdd = [];

      // Collect all non-aggregated columns that should be in GROUP BY
      if (decryptedData.includes("a.id") && !currentGroupBy.includes("a.id")) {
        columnsToAdd.push("a.id");
      }
      if (decryptedData.includes("c.nmdept") && !currentGroupBy.includes("c.nmdept")) {
        columnsToAdd.push("c.nmdept");
      }
      if (decryptedData.includes("d.nmunit") && !currentGroupBy.includes("d.nmunit")) {
        columnsToAdd.push("d.nmunit");
      }

      // Rebuild GROUP BY clause with all necessary columns
      if (columnsToAdd.length > 0) {
        const newGroupBy = `GROUP BY ${currentGroupBy}, ${columnsToAdd.join(", ")}`;
        decryptedData = decryptedData.replace(groupByRegex, newGroupBy);
      }
    }

    console.log("Fixed Query:", decryptedData);

    const resultsQuery = `${decryptedData} LIMIT :limit OFFSET :offset`;
    const totalCountQuery = `SELECT COUNT(*) AS totalCount FROM (${decryptedData}) AS totalCountSubquery`;

    const totalDataQuery = `
            SELECT 
                SUM(target_blokir) AS totalTargetBlokir, 
                SUM(dispensasi_blokir) AS totalDispenBlokir,
                SUM(sudah_blokir) AS totalNilaiBlokir, 
                SUM(sisa) AS totalSisaBlokir 
            FROM (${decryptedData}) AS totalDataSubquery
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

    const decryptedData = Buffer.from(queryParams, "base64").toString("utf-8").replace(/"/g, "");

    console.log("Decrypted Data:", decryptedData);

    const resultsQuery = `${decryptedData} LIMIT :limit OFFSET :offset`;
    const totalCountQuery = `SELECT COUNT(*) AS totalCount FROM (${decryptedData}) AS totalCountSubquery`;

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
