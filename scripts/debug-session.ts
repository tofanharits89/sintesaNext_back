import { sessionCache } from "../src/modules/auth/services/session/config.js";

const userId = process.argv[2];

if (!userId) {
  console.error("Usage: tsx scripts/debug-session.ts <userId>");
  process.exit(1);
}

const main = async () => {
  const session = await sessionCache.get(`user_session:${userId}`);
  const refresh = await sessionCache.get(`user_refresh:${userId}`);
  let tokenActiveVal: any = null;
  let tokenActiveKey: string | null = null;
  if (typeof session === "string" && session.length === 64) {
    tokenActiveKey = `token_active:${session}`;
    tokenActiveVal = await sessionCache.get(tokenActiveKey);
  }

  console.log({ session, refresh, tokenActiveKey, tokenActiveVal });
  process.exit(0);
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
