import { Router } from "express";
import {
  tayangMonitoringBlokir,
  tayangMonitoringBlokirSatker,
  editDispenBlokir,
} from '../controller/blokir.controller.js';

const router = Router();

/**
 * GET /api/blokir/monitoring
 * Tayangkan monitoring blokir dengan pagination
 * Query params: queryParams (encrypted), limit, page, user
 */
router.get("/monitoring/:queryParams", tayangMonitoringBlokir);

/**
 * GET /api/blokir/monitoring-satker
 * Tayangkan monitoring blokir satker dengan pagination
 * Query params: queryParams (encrypted), limit, page, user
 */
router.get("/monitoring-satker/:queryParams", tayangMonitoringBlokirSatker);

/**
 * PATCH /api/blokir/update-dispen
 * Edit dispensasi blokir
 * Body: { id, dispensasi_blokir }
 */
router.patch("/update-dispen", editDispenBlokir);

export default router;
