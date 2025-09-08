/*
  Backfill unread_counters and last_message_at

  - For each conversation, set conversations.last_message_at = MAX(messages.created_at)
  - For each (conversation_id, user_id) participant, compute unread_count by counting messages
    where recipient_id = user_id and (opened_status does not include user_id OR, if missing, read_status does not include user_id)
  - Insert rows into unread_counters (id, conversation_id, user_id, unread_count) with upsert semantics

  Safety:
  - This script is idempotent
  - Run in batches to avoid long locks

  Usage:
  - node scripts/backfill-unread-counters.js
*/

import dotenv from "dotenv";
import { v4 as uuidv4 } from "uuid";
import sequelize from "../src/config/sequelize.js";

dotenv.config();

async function backfillLastMessageAt(batchSize = 500) {
  console.log("[backfill] Updating conversations.last_message_at ...");
  // Update in batches using raw SQL to compute max per conversation
  const [convIdsRows] = await sequelize.query(`SELECT id FROM conversations`);
  const convIds = convIdsRows.map((r) => r.id);

  for (let i = 0; i < convIds.length; i += batchSize) {
    const batch = convIds.slice(i, i + batchSize);
    await sequelize.query(
      `UPDATE conversations c
       JOIN (
         SELECT conversation_id, MAX(created_at) AS lm
         FROM messages
         WHERE conversation_id IN (:batch)
         GROUP BY conversation_id
       ) m ON m.conversation_id = c.id
       SET c.last_message_at = m.lm, c.updated_at = NOW()`,
      { replacements: { batch } },
    );
    console.log(`[backfill] last_message_at updated for batch ${i}/${convIds.length}`);
  }
}

async function backfillUnreadCounters(batchSize = 500) {
  console.log("[backfill] Populating unread_counters ...");
  // Collect participant pairs
  const [participants] = await sequelize.query(
    `SELECT conversation_id, user_id
     FROM conversation_participants`,
  );

  for (let i = 0; i < participants.length; i += batchSize) {
    const batch = participants.slice(i, i + batchSize);
    const convIds = [...new Set(batch.map((b) => b.conversation_id))];
    const userIds = [...new Set(batch.map((b) => b.user_id))];

    // Compute unread per (conv,user)
    // Try opened_status first
    let rows;
    try {
      const [r] = await sequelize.query(
        `SELECT conversation_id, recipient_id AS user_id, COUNT(*) AS unread_count
         FROM messages
         WHERE conversation_id IN (:convIds)
           AND recipient_id IN (:userIds)
           AND is_deleted = 0
           AND (opened_status IS NULL OR opened_status NOT LIKE CONCAT('%"', recipient_id, '":%'))
         GROUP BY conversation_id, recipient_id`,
        { replacements: { convIds, userIds } },
      );
      rows = r;
    } catch (e) {
      const [r] = await sequelize.query(
        `SELECT conversation_id, recipient_id AS user_id, COUNT(*) AS unread_count
         FROM messages
         WHERE conversation_id IN (:convIds)
           AND recipient_id IN (:userIds)
           AND is_deleted = 0
           AND (read_status IS NULL OR read_status NOT LIKE CONCAT('%"', recipient_id, '":%'))
         GROUP BY conversation_id, recipient_id`,
        { replacements: { convIds, userIds } },
      );
      rows = r;
    }

    // Upsert rows
    for (const r of rows) {
      await sequelize.query(
        `INSERT INTO unread_counters (id, conversation_id, user_id, unread_count, updated_at)
         VALUES (:id, :conv, :uid, :cnt, NOW())
         ON DUPLICATE KEY UPDATE unread_count = VALUES(unread_count), updated_at = VALUES(updated_at)`,
        {
          replacements: {
            id: uuidv4(),
            conv: r.conversation_id,
            uid: r.user_id,
            cnt: Number(r.unread_count) || 0,
          },
        },
      );
    }

    // Ensure zero rows for those with no unread
    for (const b of batch) {
      await sequelize.query(
        `INSERT INTO unread_counters (id, conversation_id, user_id, unread_count, updated_at)
         VALUES (:id, :conv, :uid, 0, NOW())
         ON DUPLICATE KEY UPDATE updated_at = VALUES(updated_at)`,
        { replacements: { id: uuidv4(), conv: b.conversation_id, uid: b.user_id } },
      );
    }

    console.log(`[backfill] unread_counters upserted for batch ${i}/${participants.length}`);
  }
}

async function main() {
  try {
    await sequelize.authenticate();
    console.log("[backfill] Connected to DB");
    await backfillLastMessageAt();
    await backfillUnreadCounters();
    console.log("[backfill] Done");
    process.exit(0);
  } catch (e) {
    console.error("[backfill] Error", e);
    process.exit(1);
  }
}

main();
