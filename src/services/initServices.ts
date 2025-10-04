/**
 * Service Initialization
 * 
 * Initializes all services that require Redis or other dependencies
 * Call this during application startup
 */

import { Redis } from "ioredis";
import { initDistributedLockService } from "./distributedLock.js";
import { initTokenVersioningService } from '../modules/auth/services/token-versioning.service.js';
import logger from "../config/logger.js";

let servicesInitialized = false;

/**
 * Initialize all services
 */
export async function initializeServices(redis: Redis): Promise<void> {
  if (servicesInitialized) {
    logger.warn("[Services] Services already initialized, skipping");
    return;
  }

  try {
    logger.info("[Services] Initializing services...");

    // Initialize distributed lock service
    initDistributedLockService(redis);
    logger.info("[Services] ✅ Distributed lock service initialized");

    // Initialize token versioning service
    initTokenVersioningService(redis);
    logger.info("[Services] ✅ Token versioning service initialized");

    servicesInitialized = true;
    logger.info("[Services] ✅ All services initialized successfully");
  } catch (error: any) {
    logger.error("[Services] ❌ Failed to initialize services:", error.message);
    throw error;
  }
}

/**
 * Check if services are initialized
 */
export function areServicesInitialized(): boolean {
  return servicesInitialized;
}

/**
 * Get service health status
 */
export async function getServiceHealth(): Promise<{
  initialized: boolean;
  services: {
    distributedLock: boolean;
    tokenVersioning: boolean;
  };
}> {
  return {
    initialized: servicesInitialized,
    services: {
      distributedLock: servicesInitialized,
      tokenVersioning: servicesInitialized,
    },
  };
}
