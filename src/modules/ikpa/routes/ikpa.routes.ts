import { Router } from "express";
import { getAllIkpa, createIkpa, updateIkpa, deleteIkpa } from "../controller/ikpa.controller";

const router = Router();

router.get("/", getAllIkpa);
router.post("/", createIkpa);
router.put("/:id", updateIkpa);
router.delete("/:id", deleteIkpa);

export default router;
