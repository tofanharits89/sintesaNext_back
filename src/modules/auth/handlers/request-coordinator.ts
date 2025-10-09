/**
 * Request Deduplication Coordinator
 * 
 * Prevents multiple identical requests from running simultaneously
 * by tracking in-flight requests and deduplicating them.
 */

import logger from "../../../config/logger.js";

interface PendingRequest<T> {
  promise: Promise<T>;
  timestamp: number;
  resolve: (value: T) => void;
  reject: (reason: any) => void;
}

class RequestCoordinator {
  private pendingRequests = new Map<string, PendingRequest<any>>();
  private readonly REQUEST_TIMEOUT = 30000; // 30 seconds max wait

  /**
   * Execute a function with request deduplication
   * If the same key is already being processed, returns the existing promise
   */
  async execute<T>(
    key: string,
    fn: () => Promise<T>,
    options: { timeout?: number } = {}
  ): Promise<T> {
    const timeout = options.timeout || this.REQUEST_TIMEOUT;

    // Check if request is already in progress
    const existing = this.pendingRequests.get(key);
    if (existing) {
      logger.info(`[RequestCoordinator] Request deduplicated: ${key}`, {
        waitTime: Date.now() - existing.timestamp,
      });
      return existing.promise;
    }

    // Create new promise for this request
    let resolve: ((value: T) => void) | undefined;
    let reject: ((reason: any) => void) | undefined;
    
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });

    // Store the pending request
    const pendingRequest: PendingRequest<T> = {
      promise,
      timestamp: Date.now(),
      resolve: resolve!,
      reject: reject!,
    };

    this.pendingRequests.set(key, pendingRequest);

    // Set timeout to clean up hanging requests
    const timeoutId = setTimeout(() => {
      if (this.pendingRequests.has(key)) {
        logger.warn(`[RequestCoordinator] Request timeout: ${key}`, {
          duration: Date.now() - pendingRequest.timestamp,
        });
        this.pendingRequests.delete(key);
        if (reject) reject(new Error(`Request timeout: ${key}`));
      }
    }, timeout);

    try {
      logger.debug(`[RequestCoordinator] Executing request: ${key}`);
      const result = await fn();
      
      clearTimeout(timeoutId);
      this.pendingRequests.delete(key);
      if (resolve) resolve(result);
      
      return result;
    } catch (error) {
      clearTimeout(timeoutId);
      this.pendingRequests.delete(key);
      if (reject) reject(error);
      throw error;
    }
  }

  /**
   * Check if a request is currently pending
   */
  isPending(key: string): boolean {
    return this.pendingRequests.has(key);
  }

  /**
   * Get count of pending requests
   */
  getPendingCount(): number {
    return this.pendingRequests.size;
  }

  /**
   * Clean up old requests (maintenance)
   */
  cleanup(): void {
    const now = Date.now();
    const MAX_AGE = 60000; // 1 minute

    for (const [key, request] of this.pendingRequests.entries()) {
      if (now - request.timestamp > MAX_AGE) {
        logger.warn(`[RequestCoordinator] Cleaning up old request: ${key}`, {
          age: now - request.timestamp,
        });
        this.pendingRequests.delete(key);
        request.reject(new Error("Request cleaned up due to age"));
      }
    }
  }

  /**
   * Force clear a specific request (emergency use)
   */
  clear(key: string): boolean {
    const request = this.pendingRequests.get(key);
    if (request) {
      this.pendingRequests.delete(key);
      request.reject(new Error("Request cleared"));
      return true;
    }
    return false;
  }

  /**
   * Clear all pending requests (emergency use)
   */
  clearAll(): number {
    const count = this.pendingRequests.size;
    this.pendingRequests.clear();
    return count;
  }
}

// Singleton instance
const requestCoordinator = new RequestCoordinator();

// Periodic cleanup
setInterval(() => {
  requestCoordinator.cleanup();
}, 30000); // Every 30 seconds

export default requestCoordinator;