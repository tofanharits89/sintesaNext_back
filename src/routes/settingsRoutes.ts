import { Router, Response } from "express";
import { authenticate, requireRole } from "../middleware/auth.js";
import { sendSuccess } from "../utils/responseHelpers.js";
import logger from "../config/logger.js";
import { createControllerError } from "../utils/controllerHelpers.js";

const router = Router();

// Apply authentication middleware to all routes
router.use(authenticate);

/**
 * GET /api/v1/settings
 * Get system settings (admin only)
 */
router.get("/", requireRole("settings", "view"), async (_req, res: Response) => {
  try {
    // Return basic system settings that can be managed by admins
    const settings = {
      system: {
        maintenance: false,
        debug: process.env.NODE_ENV === "development",
        cacheTTL: 3600, // 1 hour default
        sessionTimeout: 7200, // 2 hours
      },
      features: {
        messaging: true,
        notifications: true,
        analytics: true,
        whatsapp: !!process.env.WHATSAPP_ENABLED,
      },
      security: {
        rateLimitEnabled: true,
        csrfProtection: true,
        passwordComplexity: true,
      },
    };

    return sendSuccess(res, settings, "Settings retrieved successfully");
  } catch (error) {
    logger.error("Failed to retrieve settings:", error);
    throw createControllerError(error, "Failed to retrieve settings");
  }
});

/**
 * PUT /api/v1/settings
 * Update system settings (super_admin only)
 */
router.put("/", requireRole("settings", "edit"), async (req, res: Response) => {
  try {
    const { system, features, security } = req.body;

    // Validate settings structure
    const allowedKeys = ["maintenance", "debug", "cacheTTL", "sessionTimeout"];
    const systemKeys = Object.keys(system || {});
    const invalidKeys = systemKeys.filter(key => !allowedKeys.includes(key));

    if (invalidKeys.length > 0) {
      const error = new Error(`Invalid system settings: ${invalidKeys.join(", ")}`);
      (error as any).statusCode = 400;
      throw createControllerError(error, "Invalid settings");
    }

    // In a real implementation, you would:
    // 1. Validate each setting value
    // 2. Update environment variables or database
    // 3. Restart services if needed
    // 4. Log changes for audit

    logger.info("Settings updated by admin", {
      userId: req.user?.id,
      settings: { system, features, security },
    });

    return sendSuccess(res, null, "Settings updated successfully");
  } catch (error) {
    logger.error("Failed to update settings:", error);
    throw createControllerError(error, "Failed to update settings");
  }
});

/**
 * GET /api/v1/settings/whatsapp
 * Get WhatsApp integration settings
 */
router.get("/whatsapp", requireRole("settings", "view"), async (_req, res: Response) => {
  try {
    const whatsappSettings = {
      enabled: !!process.env.WHATSAPP_ENABLED,
      phoneNumber: process.env.WHATSAPP_PHONE_NUMBER || "",
      webhookUrl: process.env.WHATSAPP_WEBHOOK_URL || "",
      apiToken: process.env.WHATSAPP_API_TOKEN ? "***" : "",
    };

    return sendSuccess(res, whatsappSettings, "WhatsApp settings retrieved");
  } catch (error) {
    logger.error("Failed to retrieve WhatsApp settings:", error);
    throw createControllerError(error, "Failed to retrieve WhatsApp settings");
  }
});

/**
 * PUT /api/v1/settings/whatsapp
 * Update WhatsApp integration settings
 */
router.put("/whatsapp", requireRole("settings", "edit"), async (req, res: Response) => {
  try {
    const { enabled, phoneNumber, webhookUrl, apiToken } = req.body;

    // Validate WhatsApp settings
    if (enabled && (!phoneNumber || !webhookUrl)) {
      const error = new Error("Phone number and webhook URL are required when WhatsApp is enabled");
      (error as any).statusCode = 400;
      throw createControllerError(error, "Invalid WhatsApp settings");
    }

    // In a real implementation, you would:
    // 1. Validate phone number format
    // 2. Test webhook URL
    // 3. Securely store API token
    // 4. Update environment variables or secure storage

    logger.info("WhatsApp settings updated", {
      userId: req.user?.id,
      enabled,
      phoneNumber: phoneNumber ? "***" : "",
    });

    return sendSuccess(res, null, "WhatsApp settings updated successfully");
  } catch (error) {
    logger.error("Failed to update WhatsApp settings:", error);
    throw createControllerError(error, "Failed to update WhatsApp settings");
  }
});

export default router;