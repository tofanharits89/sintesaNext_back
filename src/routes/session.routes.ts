import express from "express";
import { authenticate } from "../middleware/auth.js";
import { requireRole } from "../middleware/authorize.js";
import { getSessionStats, cleanupExpiredSessions } from "../middleware/sessionMiddleware.js";
import logger from "../config/logger.js";

const router = express.Router();

/**
 * @route GET /api/v1/sessions/stats
 * @desc Get session statistics and monitoring data
 * @access Admin only
 */
router.get(
  "/stats",
  authenticate as any,
  (requireRole as any)("super_admin", "co_admin") as any,
  async (req: any, res: any) => {
    try {
      const stats = await getSessionStats();

      logger.info("Session stats requested", {
        userId: req.user.id,
        userRole: req.user.role,
        sessionId: req.sessionID,
      });

      res.status(200).json({
        success: true,
        data: {
          ...stats,
          timestamp: new Date().toISOString(),
          requestedBy: {
            userId: req.user.id,
            role: req.user.role,
          },
        },
      });
    } catch (error: any) {
      logger.error("Error getting session stats:", {
        error: error.message,
        stack: error.stack,
        userId: req.user?.id,
      });

      res.status(500).json({
        success: false,
        message: "Failed to retrieve session statistics",
        error: process.env.NODE_ENV === "development" ? error.message : undefined,
      });
    }
  },
);

/**
 * @route POST /api/v1/sessions/cleanup
 * @desc Manually trigger session cleanup
 * @access Admin only
 */
router.post(
  "/cleanup",
  authenticate as any,
  (requireRole as any)("super_admin", "co_admin") as any,
  async (req: any, res: any) => {
    try {
      const result = await cleanupExpiredSessions();

      logger.info("Session cleanup triggered", {
        userId: req.user.id,
        userRole: req.user.role,
        result,
      });

      res.status(200).json({
        success: true,
        message: "Session cleanup completed",
        data: {
          ...result,
          timestamp: new Date().toISOString(),
          triggeredBy: {
            userId: req.user.id,
            role: req.user.role,
          },
        },
      });
    } catch (error: any) {
      logger.error("Error during session cleanup:", {
        error: error.message,
        stack: error.stack,
        userId: req.user?.id,
      });

      res.status(500).json({
        success: false,
        message: "Failed to cleanup sessions",
        error: process.env.NODE_ENV === "development" ? error.message : undefined,
      });
    }
  },
);

/**
 * @route GET /api/v1/sessions/current
 * @desc Get current session information
 * @access Authenticated users
 */
router.get("/current", authenticate as any, (req: any, res: any) => {
  try {
    const sessionInfo = {
      sessionId: req.sessionID,
      userId: req.user.id,
      userRole: req.user.role,
      sessionData: {
        isNew: req.session.isNew,
        cookie: {
          maxAge: req.session.cookie.maxAge,
          expires: req.session.cookie.expires,
          secure: req.session.cookie.secure,
          httpOnly: req.session.cookie.httpOnly,
          sameSite: req.session.cookie.sameSite,
        },
      },
      timestamp: new Date().toISOString(),
    };

    res.status(200).json({
      success: true,
      data: sessionInfo,
    });
  } catch (error: any) {
    logger.error("Error getting current session info:", {
      error: error.message,
      userId: req.user?.id,
      sessionId: req.sessionID,
    });

    res.status(500).json({
      success: false,
      message: "Failed to retrieve session information",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
});

/**
 * @route DELETE /api/v1/sessions/current
 * @desc Destroy current session (logout)
 * @access Authenticated users
 */
router.delete("/current", authenticate as any, (req: any, res: any) => {
  try {
    const sessionId = req.sessionID;
    const userId = req.user.id;

    req.session.destroy((err: any) => {
      if (err) {
        logger.error("Error destroying session:", {
          error: err.message,
          sessionId,
          userId,
        });

        return res.status(500).json({
          success: false,
          message: "Failed to destroy session",
          error: process.env.NODE_ENV === "development" ? err.message : undefined,
        });
      }

      // Clear session cookie
      res.clearCookie("sintesa.sid");

      logger.info("Session destroyed successfully", {
        sessionId,
        userId,
      });

      res.status(200).json({
        success: true,
        message: "Session destroyed successfully",
        data: {
          sessionId,
          userId,
          timestamp: new Date().toISOString(),
        },
      });
    });
  } catch (error: any) {
    logger.error("Error in session destroy endpoint:", {
      error: error.message,
      userId: req.user?.id,
      sessionId: req.sessionID,
    });

    res.status(500).json({
      success: false,
      message: "Failed to process session destruction",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
});

export default router;
