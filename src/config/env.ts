import dotenv from "dotenv";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

let loaded = false;

export function loadEnv(opts: { force?: boolean } = {}) {
  if (loaded && !opts.force) return;

  const envFile = process.env.ENV_FILE || (process.env.NODE_ENV === "production" ? ".env.production" : ".env.local");
  // Resolve to backend root (two levels up from config/)
  const primary = join(__dirname, "..", "..", envFile);

  // Only load the selected file; no fallback to .env
  dotenv.config({ path: primary } as any);

  loaded = true;
}
