import express from "express";
import { SavedQueryController } from '../controllers/saved-query.controller.js';
import {
  validateCreateSavedQuery,
  validateUpdateSavedQuery,
  validateGetSavedQueries,
  validateSavedQueryId,
  validateBulkDelete,
  validateUniqueQueryName,
  handleValidationErrors,
} from '../../../validators/savedQueryValidator.js';
import {
  savedQueryAuth,
  savedQueryOwnerAuth,
  verifyQueryOwnership,
} from '../../auth/middleware/saved-query-auth.middleware.js';

const router = express.Router();

/**
 * POST /api/saved-queries
 * Create a new saved query
 */
router.post(
  "/",
  savedQueryAuth,
  validateCreateSavedQuery,
  handleValidationErrors,
  validateUniqueQueryName,
  SavedQueryController.createQuery,
);

/**
 * GET /api/saved-queries/stats
 * Get user's saved query statistics
 */
router.get("/stats", savedQueryAuth, SavedQueryController.getQueryStats);

/**
 * GET /api/saved-queries/check-name
 * Check if a query name exists for the user
 */
router.get("/check-name", savedQueryAuth, SavedQueryController.checkNameExists);

/**
 * GET /api/saved-queries
 * Get user's saved queries with pagination and search
 */
router.get(
  "/",
  savedQueryAuth,
  validateGetSavedQueries,
  handleValidationErrors,
  SavedQueryController.getUserQueries,
);

/**
 * GET /api/saved-queries/:id
 * Get a single saved query by ID
 */
router.get(
  "/:id",
  savedQueryAuth,
  validateSavedQueryId,
  handleValidationErrors,
  verifyQueryOwnership,
  SavedQueryController.getQueryById,
);

/**
 * PUT /api/saved-queries/:id
 * Update a saved query (name and description only)
 */
router.put(
  "/:id",
  savedQueryAuth,
  validateSavedQueryId,
  validateUpdateSavedQuery,
  handleValidationErrors,
  validateUniqueQueryName,
  verifyQueryOwnership,
  SavedQueryController.updateQuery,
);

/**
 * DELETE /api/saved-queries/:id
 * Delete a saved query
 */
router.delete(
  "/:id",
  savedQueryAuth,
  validateSavedQueryId,
  handleValidationErrors,
  verifyQueryOwnership,
  SavedQueryController.deleteQuery,
);

/**
 * POST /api/saved-queries/bulk-delete
 * Bulk delete saved queries
 */
router.post(
  "/bulk-delete",
  savedQueryAuth,
  validateBulkDelete,
  handleValidationErrors,
  SavedQueryController.bulkDeleteQueries,
);

export default router;

