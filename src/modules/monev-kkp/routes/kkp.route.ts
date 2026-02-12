import { Router } from "express";
import { getKkpKppn } from "../controller/kkp.controller.js";
import { authenticate } from "../../../middleware/auth.js";

const router = Router();

router.get("/kppn", authenticate, getKkpKppn);

export default router;
