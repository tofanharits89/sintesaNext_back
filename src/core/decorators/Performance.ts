import logger from "../../config/logger.js";

/**
 * Performance monitoring decorator
 * Logs execution time for methods
 */
export function LogPerformance(threshold: number = 1000) {
  return function (target: any, propertyName: string, descriptor: PropertyDescriptor) {
    const method = descriptor.value;

    descriptor.value = async function (this: { cache?: { has: (key: string) => boolean; get: (key: string) => any; set: (key: string, value: any, ttl?: number) => any } }, ...args: any[]) {
      const start = Date.now();
      const className = target.constructor.name;
      
      try {
        const result = await method.apply(this, args);
        const duration = Date.now() - start;
        
        if (duration > threshold) {
          logger.warn(`[PERFORMANCE] ${className}.${propertyName} took ${duration}ms (threshold: ${threshold}ms)`);
        } else {
          logger.debug(`[PERFORMANCE] ${className}.${propertyName} took ${duration}ms`);
        }
        
        return result;
      } catch (error) {
        const duration = Date.now() - start;
        logger.error(`[PERFORMANCE] ${className}.${propertyName} failed after ${duration}ms`, error);
        throw error;
      }
    };

    return descriptor;
  };
}

/**
 * Cache decorator for service methods
 */
export function Cacheable(ttl: number = 300) {
  return function (target: any, propertyName: string, descriptor: PropertyDescriptor) {
    const method = descriptor.value;

    descriptor.value = async function (this: { cache?: { has: (key: string) => boolean; get: (key: string) => any; set: (key: string, value: any, ttl?: number) => any } }, ...args: any[]) {
      const cacheKey = `${target.constructor.name}_${propertyName}_${JSON.stringify(args)}`;
      
      if (this.cache && this.cache.has(cacheKey)) {
        logger.debug(`[CACHE HIT] ${target.constructor.name}.${propertyName}`);
        return this.cache.get(cacheKey);
      }

      const result = await method.apply(this, args);
      
      if (this.cache) {
        this.cache.set(cacheKey, result, ttl);
        logger.debug(`[CACHE SET] ${target.constructor.name}.${propertyName} (TTL: ${ttl}s)`);
      }
      
      return result;
    };

    return descriptor;
  };
}

/**
 * Validation decorator
 */
export function ValidateInput(schema: any) {
  return function (target: any, propertyName: string, descriptor: PropertyDescriptor) {
    const method = descriptor.value;

    descriptor.value = async function (...args: any[]) {
      const [input] = args;
      
      // Basic validation - can be extended with Joi or similar
      if (schema.required) {
        for (const field of schema.required) {
          if (!input || input[field] === undefined || input[field] === null) {
            throw new Error(`Missing required field: ${field}`);
          }
        }
      }
      
      return method.apply(this, args);
    };

    return descriptor;
  };
}