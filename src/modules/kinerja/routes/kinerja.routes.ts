import { Router } from "express";
import { authenticate } from "../../../middleware/auth.js";
import * as ctrl from "../controller/kinerja.controller.js";

const router = Router();

// GET routes — read-only
router.get("/isu", authenticate, ctrl.getIsu);
router.get("/tren", authenticate, ctrl.getTren);
router.get("/output", authenticate, ctrl.getOutput);
router.get("/temuan", authenticate, ctrl.getTemuan);
router.get("/ikpa", authenticate, ctrl.getIkpa);

// POST routes — write
router.post("/isu", authenticate, ctrl.postIsu);
router.post("/tren", authenticate, ctrl.postTren);
router.post("/output", authenticate, ctrl.postOutput);
router.post("/temuan", authenticate, ctrl.postTemuan);
router.post("/ikpa", authenticate, ctrl.postIkpa);

// DELETE routes
router.delete("/temuan/:id", authenticate, ctrl.delTemuan);
router.delete("/output/:id", authenticate, ctrl.delOutput);
router.delete("/ikpa/:id", authenticate, ctrl.delIkpa);

export { router as kinerjaRoutes };
