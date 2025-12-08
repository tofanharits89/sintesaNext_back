export async function generateOTP(secretKey: string): Promise<string> {
  // Dynamically import speakeasy to remain compatible with ESM runtime
  const speakeasy = await import("speakeasy");
  const otp = (speakeasy as any).totp({ secret: secretKey, encoding: "base32" });
  return otp;
}
