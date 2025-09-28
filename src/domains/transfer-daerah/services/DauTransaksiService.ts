import { BaseService } from "../../../core/base-classes/BaseService.js";
import { DauTransaksiRepository } from "../repositories/DauTransaksiRepository.js";
import { DauTransaksiQuery, DauDetailTransaksiBody } from "../types/index.js";

export class DauTransaksiService extends BaseService {
  constructor(private repository: DauTransaksiRepository) {
    super(300); // 5 minutes cache
  }

  async getDauTransaksi(query: DauTransaksiQuery) {
    const cacheKey = this.getCacheKey(
      'dau_transaksi',
      query.thang || 'all',
      query.kdkppn || 'all',
      query.kdpemda || 'all',
      query.bulan || 'all'
    );

    return this.getOrCache(cacheKey, async () => {
      this.logger.info("Executing DAU Transaksi query", query);
      return await this.repository.findDauTransaksi(query);
    });
  }

  async createDauDetailTransaksi(data: DauDetailTransaksiBody) {
    const missing = this.validateRequired(data, ['thang', 'kdkppn', 'kdpemda']);
    if (missing.length > 0) {
      throw new Error(`Missing required fields: ${missing.join(', ')}`);
    }

    try {
      const result = await this.repository.createDauDetailTransaksi(data);
      this.cache.flushAll(); // Clear all cache after creation
      return result;
    } catch (error) {
      this.handleError(error, 'createDauDetailTransaksi');
    }
  }

  async getDauRekapBulanan(kdpemda: string, bulan: string) {
    if (!kdpemda || !bulan) {
      throw new Error('kdpemda and bulan are required');
    }

    const cacheKey = this.getCacheKey('dau_rekap_bulanan', kdpemda, bulan);
    
    return this.getOrCache(cacheKey, async () => {
      this.logger.info("Executing DAU Rekap Bulanan query", { kdpemda, bulan });
      return await this.repository.findDauRekapBulanan(kdpemda, bulan);
    });
  }

  async getDauRekapByPemda(kdpemda: string) {
    if (!kdpemda) {
      throw new Error('kdpemda is required');
    }

    const cacheKey = this.getCacheKey('dau_rekap', kdpemda);
    
    return this.getOrCache(cacheKey, async () => {
      this.logger.info("Executing DAU Rekap by pemda query", { kdpemda });
      return await this.repository.findDauRekapByPemda(kdpemda);
    });
  }
}