import { Request, Response } from 'express';
import { EpaRekapService } from '../services/epa-rekap.service.js';

export class EpaRekapController {
  private service: EpaRekapService;

  constructor() {
    this.service = new EpaRekapService();
  }

  async getRekapEpaData(req: Request, res: Response): Promise<void> {
    try {
      const {
        tahun,
        triwulan,
        kddept,
        kdgbkpk,
        page = 1,
        limit = 50,
      } = req.query;

      const filters = {
        tahun: tahun as string | null,
        triwulan: triwulan as string | null,
        kddept: kddept as string | null,
        kdgbkpk: kdgbkpk as string | null,
      };

      const pageNum = Math.max(1, parseInt(page as string) || 1);
      const limitNum = Math.min(100, Math.max(1, parseInt(limit as string) || 50));

      console.log('[EpaRekapController] Query params:', { 
        filters, 
        pageNum, 
        limitNum,
        rawPage: page,
        rawLimit: limit
      });

      const result = await this.service.getRekapEpaData(filters, pageNum, limitNum);

      console.log('[EpaRekapController] Response:', {
        dataLength: result.data.length,
        total: result.total,
        page: result.page,
        limit: result.limit,
        totalPages: result.totalPages,
      });

      res.json({
        success: true,
        data: result.data,
        total: result.total,
        grandTotal: result.grandTotal,
        page: result.page,
        limit: result.limit,
        totalPages: result.totalPages,
      });
    } catch (error) {
      console.error('[EpaRekapController] Error fetching rekap EPA data:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to fetch rekap EPA data',
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  async getFilterOptions(req: Request, res: Response): Promise<void> {
    try {
      const result = await this.service.getFilterOptions();

      res.json({
        success: true,
        data: result,
      });
    } catch (error) {
      console.error('[EpaRekapController] Error fetching filter options:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to fetch filter options',
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  async updateRekapEpaData(req: Request, res: Response): Promise<void> {
    try {
      const {
        thang,
        triwulan,
        kddept,
        kdgbkpk,
        rencana_sisa_realisasi,
      } = req.body;

      if (!thang || !triwulan || !kddept || !kdgbkpk || rencana_sisa_realisasi === undefined) {
        res.status(400).json({
          success: false,
          message: 'Missing required fields: thang, triwulan, kddept, kdgbkpk, rencana_sisa_realisasi',
        });
        return;
      }

      const filters = {
        thang: parseInt(thang),
        triwulan: parseInt(triwulan),
        kddept,
        kdgbkpk,
      };

      const newRencanaSisaRealisasi = parseFloat(rencana_sisa_realisasi);

      const result = await this.service.updateRekapEpaData(filters, newRencanaSisaRealisasi);

      if (result.affectedRows === 0) {
        res.status(404).json({
          success: false,
          message: 'No records found matching the provided filters',
        });
        return;
      }

      res.json({
        success: true,
        message: 'Successfully updated rekap EPA data',
        affectedRows: result.affectedRows,
      });
    } catch (error) {
      console.error('[EpaRekapController] Error updating rekap EPA data:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to update rekap EPA data',
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }
}
