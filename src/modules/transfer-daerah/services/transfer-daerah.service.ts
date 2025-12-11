import logger from "../../../config/logger.js";
import NodeCache from "node-cache";
import { DauTransaksiRepository } from "../repositories/DauTransaksiRepository.js";

// Type definitions
interface DauTransaksiQuery {
  thang?: number;
  kdkppn?: string;
  kdpemda?: string;
  bulan?: number;
}

interface DauDetailTransaksiBody {
  thang: string;
  kdkppn: string;
  kdpemda: string;
  jan?: number;
  peb?: number;
  mar?: number;
  apr?: number;
  mei?: number;
  jun?: number;
  jul?: number;
  ags?: number;
  sep?: number;
  okt?: number;
  nov?: number;
  des?: number;
}

export class TransferDaerahService {
  private cache: NodeCache;
  private repository: DauTransaksiRepository;

  constructor() {
    this.cache = new NodeCache({ stdTTL: 300 }); // 5 minutes cache
    this.repository = new DauTransaksiRepository();
  }

  /**
   * Generate cache key with prefix
   */
  private getCacheKey(prefix: string, ...params: (string | number)[]): string {
    return `${prefix}_${params.join('_')}`;
  }

  /**
   * Get data from cache or execute function
   */
  private async getOrCache<T>(
    key: string,
    fn: () => Promise<T>,
    ttl?: number
  ): Promise<T> {
    const cached = this.cache.get<T>(key);
    if (cached !== undefined) {
      return cached;
    }

    const result = await fn();
    this.cache.set(key, result, ttl || 0);
    return result;
  }

  /**
   * Validate required fields
   */
  private validateRequired(data: any, fields: string[]): string[] {
    const missing: string[] = [];
    for (const field of fields) {
      if (!data[field]) {
        missing.push(field);
      }
    }
    return missing;
  }

  /**
   * Handle service errors
   */
  private handleError(error: any, context: string): never {
    logger.error(`${context}: ${error.message}`, {
      stack: error.stack,
      context,
    });
    throw error;
  }

  /**
   * Clear cache by pattern
   */
  private clearCachePattern(pattern: string): void {
    const keys = this.cache.keys();
    const matchingKeys = keys.filter(key => key.includes(pattern));
    this.cache.del(matchingKeys);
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
      logger.info("Executing DAU Transaksi query", query);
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
    // Enhanced validation
    if (!kdpemda || !bulan || kdpemda.trim() === "" || bulan.trim() === "") {
      throw new Error('kdpemda and bulan are required and must be non-empty');
    }

    // Validate that bulan is a valid number between 1-12
    const bulanNum = parseInt(bulan);
    if (isNaN(bulanNum) || bulanNum < 1 || bulanNum > 12) {
      throw new Error(`bulan must be a valid number between 1 and 12, received: ${bulan}`);
    }

    const cacheKey = this.getCacheKey('dau_rekap_bulanan', kdpemda, bulan);

    return this.getOrCache(cacheKey, async () => {
      logger.info("Executing DAU Rekap Bulanan query", { kdpemda, bulan });
      return await this.repository.findDauRekapBulanan(kdpemda, bulan);
    });
  }

  async getDauRekapByPemda(kdpemda: string) {
    // Enhanced validation
    if (!kdpemda || kdpemda.trim() === "") {
      throw new Error('kdpemda is required and must be non-empty');
    }

    const cacheKey = this.getCacheKey('dau_rekap', kdpemda);

    return this.getOrCache(cacheKey, async () => {
      logger.info("Executing DAU Rekap by pemda query", { kdpemda });
      return await this.repository.findDauRekapByPemda(kdpemda);
    });
  }

  /**
   * Clear all cache - useful for testing or admin operations
   */
  clearCache(): void {
    this.cache.flushAll();
  }

  /**
   * Get cache statistics
   */
  getCacheStats(): any {
    return this.cache.getStats();
  }
}