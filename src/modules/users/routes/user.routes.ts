import express from "express";
import {
  getAllUsers,
  getUserById,
  createUser,
  updateUser,
  deleteUser,
  updateProfile,
  getAdminUsers,
} from "../controllers/user.controller.js";
import { mapUserFieldsToFrontend } from "../../../utils/fieldMapper.js";
import { authenticate } from "../../../middleware/auth.js";
import { authorize, authorizeOwnerOrAdmin } from "../../../middleware/authorize.js";
import { requireRoleHierarchy } from "../../../middleware/auth.js";
import { getMe } from "../../auth/controllers/user.controller.js";
import { noCache } from "../../../middleware/cacheMiddleware.js";

const router = express.Router();

// All routes require authentication
router.use(authenticate);

// User management routes (requires user management permissions)
router.get("/", authorize("users", "view"), getAllUsers);
// Allow any authenticated user to fetch admin list (for messaging recipients)
router.get("/admins", getAdminUsers);
router.get("/:id", authorize("users", "view"), getUserById);
router.post("/", authorize("users", "create"), createUser);
router.put("/:id", authorize("users", "edit"), updateUser);
router.delete("/:id", authorize("users", "delete"), deleteUser);

// Profile routes (users can update their own profile)
// Use getMe to fetch fresh user from DB to avoid stale cached req.user and disable caching
router.get("/profile/me", noCache, (req: any, res: any, next: any) =>
  (getMe as any)(req, res).catch(next),
);
router.put("/profile/me", updateProfile);

export default router;
