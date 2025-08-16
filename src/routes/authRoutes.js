import express from 'express';
import { 
  login, 
  logout, 
  refreshToken, 
  getMe, 
  verifyToken 
} from '../controllers/authController.js';
import { authenticate, optionalAuthenticate } from '../middleware/auth.js';

const router = express.Router();

// Public routes
router.post('/login', login);
router.post('/refresh-token', refreshToken);

// Optional auth routes
router.post('/logout', optionalAuthenticate, logout);

// Protected routes
router.get('/me', authenticate, getMe);
router.get('/verify', authenticate, verifyToken);

export default router;
