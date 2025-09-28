import { Request, Response } from "express";
import { BaseController } from "../../../core/base-classes/BaseController.js";
import { DauTransaksiService } from "../services/DauTransaksiService.js";
import { DauTransaksiRepository } from "../repositories/DauTransaksiRepository.js";
import { DauTransaksiQuery, DauDetailTransaksiBody } from "../types/index.js";

export class DauTransaksiController extends BaseController {
  private service: DauTransaksiService;

  constructor() {
    super();
    const repository = new DauTransaksiRepository();
    this.service = new DauTransaksiService(repository);
  }

  getDauTransaksi = async (req: Request, res: Response): Promise<Response> => {
    try {
      const query: DauTransaksiQuery = {
        thang: req.query.thang ? Number(req.query.thang) : undefined,
        kdkppn: req.query.kdkppn?.toString().trim() || undefined,
        kdpemda: req.query.kdpemda?.toString().trim() || undefined,
        bulan: req.query.bulan ? Number(req.query.bulan) : undefined,
      };

      const data = await this.service.getDauTransaksi(query);
      return this.ok(res, data);
    } catch (error) {
      return this.internalServerError(res, error as Error);
    }
  };

  createDauDetailTransaksi = async (req: Request, res: Response): Promise<Response> => {
    try {
      const data: DauDetailTransaksiBody = req.body;
      await this.service.createDauDetailTransaksi(data);
      return this.created(res, null, "DAU Detail Transaksi created successfully");
    } catch (error) {
      if ((error as Error).message.includes("Missing required fields")) {
        return this.badRequest(res, (error as Error).message);
      }
      return this.internalServerError(res, error as Error);
    }
  };

  getDauRekapBulanan = async (req: Request, res: Response): Promise<Response> => {
    try {
      const { kdpemda, bulan } = req.query as { kdpemda?: string; bulan?: string };
      
      if (!kdpemda || !bulan) {
        return this.badRequest(res, "kdpemda and bulan are required");
      }

      const data = await this.service.getDauRekapBulanan(kdpemda, bulan);
      return this.ok(res, data);
    } catch (error) {
      return this.internalServerError(res, error as Error);
    }
  };

  getDauRekapByPemda = async (req: Request, res: Response): Promise<Response> => {
    try {
      const { kdpemda } = req.query as { kdpemda?: string };
      
      if (!kdpemda) {
        return this.badRequest(res, "kdpemda is required");
      }

      const data = await this.service.getDauRekapByPemda(kdpemda);
      return this.ok(res, data);
    } catch (error) {
      return this.internalServerError(res, error as Error);
    }
  };
}