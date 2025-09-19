import { validationResult } from "express-validator";
import { ValidationError } from "../utils/standardErrors.js";
import { createErrorResponse } from "../utils/responseUtils.js";
import { createUserFriendlyError } from "../utils/errorHandling.js";
import logger from "../config/logger.js";

export function handleValidationErrors(req: any, res: any, next: any) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const validationErrors = errors.array();
    const primaryError: any = validationErrors[0];
    const validationError = new ValidationError(
      primaryError.msg,
      primaryError.path || primaryError.param,
      {
        validationErrors: validationErrors,
        errorCount: validationErrors.length,
      },
    );

    logger.warn("Validation Error:", {
      path: req.path,
      method: req.method,
      errors: validationErrors,
      userAgent: req.headers["user-agent"],
      ip: req.ip,
    });
    return next(validationError);
  }
  next();
}

export function handleDetailedValidationErrors(req: any, res: any, next: any) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const validationErrors = errors.array();
    const errorsByField = validationErrors.reduce((acc: Record<string, any[]>, error: any) => {
      const field = error.path || error.param || "unknown";
      if (!acc[field]) acc[field] = [];
      acc[field].push({ message: error.msg, value: error.value, location: error.location });
      return acc;
    }, {} as Record<string, any[]>);

    const fieldCount = Object.keys(errorsByField).length;
    const totalErrors = validationErrors.length;

    let primaryMessage: string;
    if (fieldCount === 1) {
      const fieldName = Object.keys(errorsByField)[0];
      primaryMessage = `Validation failed for field '${fieldName}': ${validationErrors[0].msg}`;
    } else {
      primaryMessage = `Validation failed for ${fieldCount} field(s) with ${totalErrors} error(s)`;
    }

    const validationError = new ValidationError(
      primaryMessage,
      fieldCount === 1 ? Object.keys(errorsByField)[0] : null,
      {
        validationErrors: validationErrors,
        errorsByField: errorsByField,
        fieldCount: fieldCount,
        totalErrors: totalErrors,
      },
    );

    logger.warn("Detailed Validation Error:", {
      path: req.path,
      method: req.method,
      errorsByField: errorsByField,
      fieldCount: fieldCount,
      totalErrors: totalErrors,
      userAgent: req.headers["user-agent"],
      ip: req.ip,
    });

    return next(validationError);
  }
  next();
}

export function quickValidationCheck(req: any, res: any, next: any) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const validationErrors = errors.array();
    const primaryError: any = validationErrors[0];

    const userFriendlyError = createUserFriendlyError("validation", primaryError.msg, {
      field: primaryError.path || primaryError.param,
      validationErrors: validationErrors,
    });

    const errorResponse: any = createErrorResponse(
      "validation",
      (userFriendlyError as any)?.error?.message || primaryError.msg,
      {
        field: primaryError.path || primaryError.param,
        validationErrors: validationErrors,
        errorCount: validationErrors.length,
        requestId: req.id,
      },
    );

    errorResponse.path = req.originalUrl || req.path;
    errorResponse.timestamp = new Date().toISOString();

    logger.warn("Quick Validation Check Failed:", {
      path: req.path,
      method: req.method,
      errors: validationErrors,
    });

    return res.status(400).json(errorResponse);
  }
  next();
}

export function formatValidationErrors(errors: any[]) {
  return errors.map((error: any) => ({
    field: error.path || error.param,
    message: error.msg,
    value: error.value,
    location: error.location,
  }));
}

export function createValidationError(field: string, message: string, value: any = null) {
  return new ValidationError(message, field, {
    validationErrors: [
      { msg: message, param: field, path: field, value: value, location: "body" },
    ],
  });
}

export function createFieldValidator(fieldName: string, validator: (v: any) => boolean, errorMessage: string) {
  return (req: any, res: any, next: any) => {
    const value = req.body[fieldName];
    if (!validator(value)) {
      const validationError = createValidationError(fieldName, errorMessage, value);
      return next(validationError);
    }
    next();
  };
}

export function sanitizeAndValidate(sanitizers: any[] = []) {
  return async (req: any, res: any, next: any) => {
    try {
      for (const sanitizer of sanitizers) {
        await sanitizer.run(req);
      }
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return handleValidationErrors(req, res, next);
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

export default handleValidationErrors;

