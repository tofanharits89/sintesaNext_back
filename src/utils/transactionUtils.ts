/**
 * Database transaction utilities for better data consistency
 * Provides transaction management and rollback capabilities
 */

import sequelize from "../config/sequelize.js";
import { Transaction } from "sequelize";
import logger from "../config/logger.js";

/**
 * Execute a function within a database transaction
 * Automatically handles commit/rollback based on success/failure
 */
export const withTransaction = async <T>(
  operation: (transaction: Transaction) => Promise<T> | T,
  options: any = {}
): Promise<T> => {
  const transaction = (await (sequelize as any).transaction({
    isolationLevel: options.isolationLevel || Transaction.ISOLATION_LEVELS.READ_COMMITTED,
    ...options,
  })) as Transaction;

  const txId = (transaction as any).id;

  try {
    logger.debug("Starting database transaction", {
      transactionId: txId,
      isolationLevel: options.isolationLevel,
    });

    const result = await operation(transaction);

    await transaction.commit();

    logger.debug("Transaction committed successfully", {
      transactionId: txId,
    });

    return result;
  } catch (error: any) {
    logger.error("Transaction failed, rolling back", {
      transactionId: txId,
      error: error?.message,
      stack: error?.stack,
    });

    try {
      await transaction.rollback();
      logger.debug("Transaction rolled back successfully", {
        transactionId: txId,
      });
    } catch (rollbackError: any) {
      logger.error("Failed to rollback transaction", {
        transactionId: txId,
        rollbackError: rollbackError?.message,
      });
    }

    throw error;
  }
};

/**
 * Execute multiple operations within a single transaction
 * All operations must succeed or all will be rolled back
 */
export const withBatchTransaction = async <T>(
  operations: Array<(transaction: Transaction) => Promise<T> | T>,
  options: any = {}
): Promise<T[]> => {
  return withTransaction<T[]>(async (transaction) => {
    const results: T[] = [];

    for (let i = 0; i < operations.length; i++) {
      const operation = operations[i];

      try {
        logger.debug(`Executing batch operation ${i + 1}/${operations.length}`, {
          transactionId: (transaction as any).id,
          operationIndex: i,
        });

        const result = await operation(transaction);
        results.push(result);
      } catch (error: any) {
        logger.error(`Batch operation ${i + 1} failed`, {
          transactionId: (transaction as any).id,
          operationIndex: i,
          error: error?.message,
        });
        throw error;
      }
    }

    return results;
  }, options);
};

/**
 * Retry transaction with exponential backoff
 */
export const retryTransaction = async <T>(
  operation: () => Promise<T>,
  maxRetries = 3,
  baseDelay = 1000
): Promise<T> => {
  let lastError: any;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (error: any) {
      lastError = error;

      // Check if error is retryable (deadlock, timeout, etc.)
      const isRetryable =
        error?.name === "SequelizeTimeoutError" ||
        error?.name === "SequelizeDeadlockError" ||
        error?.name === "SequelizeConnectionError";

      if (!isRetryable || attempt === maxRetries) {
        throw error;
      }

      const delay = baseDelay * Math.pow(2, attempt - 1);
      logger.warn(`Transaction attempt ${attempt} failed, retrying in ${delay}ms`, {
        error: error?.message,
        attempt,
        maxRetries,
      });

      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  throw lastError;
};

/**
 * Health check for database connection
 */
export const checkDatabaseHealth = async (): Promise<{ healthy: boolean; message: string }> => {
  try {
    await sequelize.authenticate();
    return { healthy: true, message: "Database connection is healthy" };
  } catch (error: any) {
    logger.error("Database health check failed", { error: error?.message });
    return { healthy: false, message: error?.message };
  }
};

