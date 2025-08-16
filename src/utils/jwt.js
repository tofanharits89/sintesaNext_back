import jwt from "jsonwebtoken";
import dotenv from "dotenv";

dotenv.config();

const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-me";
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "8h";
const JWT_REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET || "dev-refresh-secret-change-me";
const JWT_REFRESH_EXPIRES_IN = process.env.JWT_REFRESH_EXPIRES_IN || "7d";

/**
 * Generate access token
 */
export const generateAccessToken = (payload) => {
  // Check if payload already has exp property to avoid JWT conflict
  const signOptions = {
    issuer: "sintesa-backend",
    audience: "sintesa-frontend",
  };

  // Only add expiresIn if payload doesn't already have exp property
  if (!payload.exp) {
    signOptions.expiresIn = JWT_EXPIRES_IN;
  }

  return jwt.sign(payload, JWT_SECRET, signOptions);
};

/**
 * Generate refresh token
 */
export const generateRefreshToken = (payload) => {
  // Check if payload already has exp property to avoid JWT conflict
  const signOptions = {
    issuer: "sintesa-backend",
    audience: "sintesa-frontend",
  };

  // Only add expiresIn if payload doesn't already have exp property
  if (!payload.exp) {
    signOptions.expiresIn = JWT_REFRESH_EXPIRES_IN;
  }

  return jwt.sign(payload, JWT_REFRESH_SECRET, signOptions);
};

/**
 * Verify access token
 */
export const verifyAccessToken = (token) => {
  try {
    return jwt.verify(token, JWT_SECRET, {
      issuer: "sintesa-backend",
      audience: "sintesa-frontend",
    });
  } catch (error) {
    throw new Error("Invalid or expired access token");
  }
};

/**
 * Verify refresh token
 */
export const verifyRefreshToken = (token) => {
  try {
    return jwt.verify(token, JWT_REFRESH_SECRET, {
      issuer: "sintesa-backend",
      audience: "sintesa-frontend",
    });
  } catch (error) {
    throw new Error("Invalid or expired refresh token");
  }
};

/**
 * Decode token without verification (useful for getting expired token data)
 */
export const decodeToken = (token) => {
  return jwt.decode(token);
};
