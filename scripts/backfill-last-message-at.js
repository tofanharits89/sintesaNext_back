#!/usr/bin/env node

// Backfill conversations.last_message_at from messages.created_at (MAX per conversation)
// If a conversation has no messages, fall back to conversations.created_at
// Safe and idempotent: running multiple times yields the same result

import sequelize from "../src/config/sequelize.js";

async function main() {
  const isDryRun = process.argv.includes("--dry-run");
  try {
    await sequelize.authenticate();

    if (isDryRun) {
      console.log("[backfill] Dry run: computing counts only...");
      const [rows] = await sequelize.query(`
        SELECT COUNT(*) AS total,
               SUM(CASE WHEN c.last_message_at IS NULL THEN 1 ELSE 0 END) AS null_last,
               SUM(CASE WHEN m.last_ts IS NOT NULL THEN 1 ELSE 0 END) AS with_msgs,
               SUM(CASE WHEN IFNULL(m.last_ts, c.created_at) <> IFNULL(c.last_message_at, '1970-01-01') THEN 1 ELSE 0 END) AS will_update
        FROM conversations c
        LEFT JOIN (
          SELECT conversation_id, MAX(created_at) AS last_ts
          FROM messages
          GROUP BY conversation_id
        ) m ON m.conversation_id = c.id
      `);
      console.log(rows[0] || rows);
      process.exit(0);
    }

    console.log("[backfill] Updating conversations.last_message_at...");

    // Wrap in a transaction for safety
    await sequelize.transaction(async (t) => {
      const [result, metadata] = await sequelize.query(
        `UPDATE conversations c
         LEFT JOIN (
           SELECT conversation_id, MAX(created_at) AS last_ts
           FROM messages
           GROUP BY conversation_id
         ) m ON m.conversation_id = c.id
         SET c.last_message_at = IFNULL(m.last_ts, c.created_at)`,
        { transaction: t },
      );

      // For MySQL: metadata is OkPacket; for other dialects, result may carry counts
      const affected =
        (metadata && (metadata.affectedRows || metadata.changedRows)) ||
        (Array.isArray(result) ? result.length : 0) ||
        0;
      console.log(`[backfill] Completed. Rows affected (approx): ${affected}`);
    });
  } catch (err) {
    console.error("[backfill] Error:", err);
    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
}

main();
