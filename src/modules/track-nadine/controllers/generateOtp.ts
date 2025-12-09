export async function generateOTP(secretKey: string): Promise<string> {
  if (!secretKey) {
    throw new Error("Missing secret key for OTP generation");
  }
  // Dynamically import speakeasy to remain compatible with ESM runtime
  const speakeasy = await import("speakeasy");
  // Force 6 digits and return padded string to preserve leading zeros
  const otp = (speakeasy as any).totp({
    secret: secretKey,
    encoding: "base32",
    digits: 6,
    step: 30,
    algorithm: "sha1",
  });
  const otpStr = String(otp).padStart(6, "0");
  console.debug("🔢 Generated OTP (padded):", otpStr, "len:", otpStr.length);
  return otpStr;
}
