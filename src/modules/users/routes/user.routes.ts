import express from "express";
import fs from "fs";
import path from "path";
import multer from "multer";
import {
  getAllUsers,
  getUserById,
  createUser,
  updateUser,
  deleteUser,
  updateProfile,
  getAdminUsers,
  uploadAvatar,
  deleteAvatar,
} from "../controllers/user.controller.js";
import { mapUserFieldsToFrontend } from "../../../utils/fieldMapper.js";
import { authenticate, requireRole } from "../../../middleware/auth.js";
import { getMe } from "../../auth/controllers/user.controller.js";
import { noCache } from "../../../middleware/cacheMiddleware.js";

// Configure multer for avatar uploads
const uploadDir = path.resolve(process.cwd(), "uploads", "avatar");
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const allowedExtensions = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (req: any, file, cb) => {
    const userId = req.user?.id || "user";
    const ext = path.extname(file.originalname || "").toLowerCase();
    const stamp = Date.now();
    cb(null, `avatar-${userId}-${stamp}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 3 * 1024 * 1024 }, // 3MB limit
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (!allowedExtensions.has(ext)) {
      cb(new Error("Format file tidak didukung. Harap pilih gambar (PNG, JPG, JPEG, WEBP, GIF)."));
      return;
    }
    cb(null, true);
  },
});

const router = express.Router();

// All routes require authentication
router.use(authenticate);

// User management routes (requires user management permissions)
router.get("/", requireRole("users", "view"), getAllUsers);
// Allow any authenticated user to fetch admin list (for messaging recipients)
router.get("/admins", getAdminUsers);
router.get("/:id", requireRole("users", "view"), getUserById);
router.post("/", requireRole("users", "create"), createUser);
router.put("/:id", requireRole("users", "edit"), updateUser);
router.delete("/:id", requireRole("users", "delete"), deleteUser);

// Profile routes (users can update their own profile)
// Use getMe to fetch fresh user from DB to avoid stale cached req.user and disable caching
router.get("/profile/me", noCache, (req: any, res: any, next: any) =>
  (getMe as any)(req, res).catch(next),
);
router.put("/profile/me", updateProfile);
router.post("/profile/avatar", upload.single("avatar"), (req: any, res: any, next: any) =>
  (uploadAvatar as any)(req, res).catch(next)
);
router.delete("/profile/avatar", (req: any, res: any, next: any) =>
  (deleteAvatar as any)(req, res).catch(next)
);

export default router;
