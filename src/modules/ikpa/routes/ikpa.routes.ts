import { Router } from "express";
import { getAllIkpa, createIkpa, updateIkpa, deleteIkpa, getIkpaStats } from "../controller/ikpa.controller";

const router = Router();

router.get("/", getAllIkpa);
router.get("/stats", getIkpaStats);
router.post("/", createIkpa);
router.put("/:id", updateIkpa);
router.delete("/:id", deleteIkpa);

export default router;
