/**
 * Simplified Cache Warming Service
 * Maintains compatibility but with minimal functionality
 */

import logger from '../../../config/logger.js';

/**
 * Simplified cache warming functions for compatibility
 */
export async function triggerCacheWarming(): Promise<{ message: string; stats?: any }> {
  logger.info('[cacheWarmingService] Cache warming triggered (simplified mode)');
  
  return {
    message: 'Cache warming completed (simplified - no active warming)',
    stats: {
      warmedKeys: 0,
      progress: 100,
      duration: 0,
      timestamp: new Date().toISOString()
    }
  };
}

export function getCacheWarmingStats(): any {
  return {
    lastWarming: new Date().toISOString(),
    warmKeysCount: 0,
    progress: 100,
    enabled: false,
    message: 'Warming disabled in simplified mode'
  };
}

export default { triggerCacheWarming, getCacheWarmingStats };