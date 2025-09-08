import express from 'express';
import rateLimit from 'express-rate-limit';
import { 
  login, 
  logout, 
  refreshToken, 
  getMe, 
  verifyToken,
  validateSessionLight
} from '../controllers/authController.js';
import { authenticate, optionalAuthenticate } from '../middleware/auth.js';

const router = express.Router();

// Rate limiters for auth endpoints
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // limit each IP to 10 login attempts per window
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many login attempts, please try again later',
    error: { code: 'RATE_LIMIT_EXCEEDED' }
  }
});

const refreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 60, // limit refresh attempts
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many token refresh attempts, please slow down',
    error: { code: 'RATE_LIMIT_EXCEEDED' }
  }
});

// Public routes
router.post('/login', loginLimiter, login);
router.post('/refresh-token', refreshLimiter, refreshToken);
// Lightweight session validation for middleware (no DB session lookup)
router.get('/session/validate', (req, res, next) => validateSessionLight(req, res));

// Optional auth routes
router.post('/logout', optionalAuthenticate, logout);

// Protected routes
router.get('/me', authenticate, getMe);
router.get('/verify', authenticate, verifyToken);

export default router;
