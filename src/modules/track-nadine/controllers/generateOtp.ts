// speakeasy lacks types in some environments; require to avoid type errors
// eslint-disable-next-line @typescript-eslint/no-var-requires
const speakeasy: any = require("speakeasy");

export function generateOTP(secretKey: string): string {
  const otp = speakeasy.totp({ secret: secretKey, encoding: "base32" });
  return otp;
}
