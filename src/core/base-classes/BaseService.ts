import logger from "../../config/logger.js";
import NodeCache from "node-cache";

export abstract class BaseService {
  protected logger = logger;
  protected cache: NodeCache;

  constructor(cacheTTL: number = 300) {
    this.cache = new NodeCache({ stdTTL: cacheTTL });
  }

  /**
   * Generate cache key with prefix
   */
  protected getCacheKey(prefix: string, ...params: (string | number)[]): string {
    return `${prefix}_${params.join('_')}`;
  }

  /**
   * Get data from cache or execute function
   */
  protected async getOrCache<T>(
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
   * Clear cache by pattern
   */
  protected clearCachePattern(pattern: string): void {
    const keys = this.cache.keys();
    const matchingKeys = keys.filter(key => key.includes(pattern));
    this.cache.del(matchingKeys);
  }

  /**
   * Validate required fields
   */
  protected validateRequired(data: any, fields: string[]): string[] {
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
  protected handleError(error: any, context: string): never {
    this.logger.error(`${context}: ${error.message}`, {
      stack: error.stack,
      context,
    });
    throw error;
  }
}