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
import { mapUserFieldsToFrontend } from "../utils/fieldMapper.js";
import { authenticate } from "../middleware/auth.js";
import { authorize, requireRole, authorizeOwnerOrAdmin } from "../middleware/authorize.js";

const router = express.Router();

// All routes require authentication
router.use(authenticate);

// User management routes (requires user management permissions)
router.get("/", authorize("users", "view"), getAllUsers);
router.get("/admins", getAdminUsers); // Get admin users for messaging
router.get("/:id", authorize("users", "view"), getUserById);
router.post("/", authorize("users", "create"), createUser);
router.put("/:id", authorize("users", "edit"), updateUser);
router.delete("/:id", authorize("users", "delete"), deleteUser);

// Profile routes (users can update their own profile)
router.get("/profile/me", (req: any, res: any) => {
  // Return current user's profile with proper field mapping
  const { password, ...userWithoutPassword } = req.user || {};
  const mappedUser = mapUserFieldsToFrontend(userWithoutPassword);
  res.json({ success: true, data: mappedUser });
});
router.put("/profile/me", updateProfile);

export default router;

