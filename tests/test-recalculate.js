import mysql from "mysql2/promise";
import { unreadCountManager } from "../src/utils/unreadCountManager.js";

(async () => {
  console.log("Testing recalculateUnreadCount function...");

  try {
    // Test with a known conversation and user
    const conversationId = "1";
    const userId = "1";

    console.log(`Testing conversation ${conversationId}, user ${userId}`);

    const count = await unreadCountManager.recalculateUnreadCount(conversationId, userId);
    console.log(`Recalculated count: ${count}`);

    // Test with another user
    const userId2 = "2";
    console.log(`Testing conversation ${conversationId}, user ${userId2}`);

    const count2 = await unreadCountManager.recalculateUnreadCount(conversationId, userId2);
    console.log(`Recalculated count: ${count2}`);
  } catch (error) {
    console.error("Error testing recalculateUnreadCount:", error);
  }
})();