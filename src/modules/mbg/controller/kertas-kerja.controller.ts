import type { Request, Response } from "express";
import logger from "../../../config/logger.js";
import { InquiryExecutionService } from "../../inquiry-data/services/inquiry-execution.service.js";
import { handleControllerError } from "../../../utils/controllerHelpers.js";
import { sendSuccess } from "../../../utils/responseHelpers.js";

/**
 * Controller for Kertas Kerja (Paper Work) data fetching
 * Utilizes InquiryExecutionService for encrypted raw SQL execution
 */
export class KertasKerjaController {
  private static inquiryExecutionService = new InquiryExecutionService();

  /**
   * POST /mbg/kertas-kerja/fetch
   * Executes an encrypted raw SQL query sent from the frontend
   */
  static async fetchData(req: Request, res: Response) {
    try {
      const { encryptedQuery, page = 1, pageSize = 50 } = req.body;
      const user = (req as any).user;

      if (!encryptedQuery) {
        return res.status(400).json({
          success: false,
          message: "encryptedQuery is required",
        });
      }

      logger.info(`[Kertas Kerja] Fetching data for user: ${user?.id}`);

      const result = await KertasKerjaController.inquiryExecutionService.executeQueryJson(
        encryptedQuery,
        user,
        Number(page),
        Number(pageSize),
      );

      return sendSuccess(res, result, "Data fetched successfully");
    } catch (error: any) {
      return handleControllerError(
        res,
        error,
        "KertasKerjaController.fetchData",
        "Failed to fetch kertas kerja data",
      );
    }
  }
}
