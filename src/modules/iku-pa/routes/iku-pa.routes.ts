import { Router } from "express";
import { getIkuKontrak } from "../controllers/iku-pa.controller.js";

const router = Router();

router.get("/kontrak", getIkuKontrak);

export default router;
