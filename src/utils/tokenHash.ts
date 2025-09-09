import crypto from "crypto";

export function sha256Hex(value: string = ""): string {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

export default {
  sha256Hex,
};

