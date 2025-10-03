/**
 * TypeScript declarations for RedisCache
 */

export interface RedisCache {
  get(key: string): Promise<any>;
  set(key: string, value: any, ttl?: number | null): Promise<boolean>;
  del(key: string): Promise<boolean>;
  has(key: string): Promise<boolean>;
  keys(): Promise<string[]>;
  flushAll(): Promise<boolean>;
  getStats(): Promise<any>;
  close(): Promise<void>;
}

export declare const dashboardCache: RedisCache;
export declare const transferCache: RedisCache;
export declare const sessionCache: RedisCache;
export declare const authCache: RedisCache;
export declare const redis: any;

export default class RedisCache {
  constructor(options?: any);
  get(key: string): Promise<any>;
  set(key: string, value: any, ttl?: number | null): Promise<boolean>;
  del(key: string): Promise<boolean>;
  has(key: string): Promise<boolean>;
  keys(): Promise<string[]>;
  flushAll(): Promise<boolean>;
  getStats(): Promise<any>;
  close(): Promise<void>;
}