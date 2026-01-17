import { Router } from "express";
import { simpanTpid, viewTpid, viewTpidQuery } from "../controller/tpid.controller.js";
import { authenticate } from "../../../middleware/auth.js";

const router = Router();

// Apply authentication middleware to all routes
router.use(authenticate);

// Route untuk menyimpan/update permasalahan TPID
router.patch("/permasalahan/simpan", simpanTpid);

// Route untuk menampilkan data permasalahan TPID
router.get("/permasalahan/view", viewTpid);

// Route untuk custom query TPID (optional match to legacy)
router.get("/permasalahan/query", viewTpidQuery);

export default router;
