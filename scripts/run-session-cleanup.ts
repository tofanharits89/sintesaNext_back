import { SessionService } from "../src/services/sessionService.ts";

(async () => {
  try {
    const result = await SessionService.cleanupExpiredSessions();
    console.log("Session cleanup result:", result);
    process.exit(0);
  } catch (err) {
    console.error("Session cleanup failed:", err);
    process.exit(1);
  }
})();
