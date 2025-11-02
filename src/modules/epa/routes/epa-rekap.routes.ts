import express, { Router } from 'express';
import { authenticate } from '../../../middleware/auth.js';
import { EpaRekapController } from '../controllers/epa-rekap.controller.js';

const router: Router = express.Router();
const controller = new EpaRekapController();

router.use(authenticate);

// Routes
router.get('/data', (req, res) => controller.getRekapEpaData(req, res));
router.get('/filters', (req, res) => controller.getFilterOptions(req, res));
router.post('/update', (req, res) => controller.updateRekapEpaData(req, res));

export default router;
