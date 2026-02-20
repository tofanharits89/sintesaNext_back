import { Router } from "express";
import { getPengendalianBelanja } from "../controller/pengendalian-belanja.controller.js";
import { authenticate } from "../../../middleware/auth.js";

const router = Router();

router.use(authenticate);

router.get("/", getPengendalianBelanja);

export default router;
