import { Router } from "express";
import * as controller from "../controllers/prognosis.controllers.js";
import { authenticate } from "../../../middleware/auth.js"; // Assuming this middleware exists

const router = Router();

// Options for filters
router.get("/getKementerian", authenticate, controller.getKementerian);
router.get("/getJenisBelanja", authenticate, controller.getJenisBelanja);
router.get("/getPagu", authenticate, controller.getPagu);
router.get("/uniteselon", authenticate, controller.getUnitEselon);
router.get("/satker", authenticate, controller.getSatker);

// Historical data fetching
router.post("/getDataKinerja", authenticate, controller.getDataKinerja);

// Available methods
router.get("/methods", authenticate, controller.getMethods);

// Validation
router.post("/validate", authenticate, controller.validateData);

// Prediction
router.post("/predict", authenticate, controller.predict);

export default router;
