/**
 * Migration: Postgres-safe messaging alignment
 * - Ensure pgcrypto extension for UUID generation
 * - Create unread_counters table (if missing) with proper constraints and indexes
 * - Backfill messages.sequence using a window function
 * - Create GIN index on messages.read_status JSONB
 */

export default {
  up: async (queryInterface, Sequelize) => {
    const qi = queryInterface;
    const seql = Sequelize;
    const transaction = await qi.sequelize.transaction();

    try {
      // 1) Ensure pgcrypto for gen_random_uuid()
      try {
        await qi.sequelize.query('CREATE EXTENSION IF NOT EXISTS "pgcrypto";', { transaction });
      } catch (e) {
        // Non-fatal: environment may restrict extension creation
      }

      // 2) Create unread_counters table if missing
      const [[existsRow]] = await qi.sequelize.query(
        "SELECT to_regclass('public.unread_counters') AS oid;",
        { transaction }
      );
      const tableMissing = !existsRow || !existsRow.oid;

      if (tableMissing) {
        await qi.createTable(
          'unread_counters',
          {
            id: {
              type: seql.UUID,
              allowNull: false,
              primaryKey: true,
              defaultValue: seql.literal('gen_random_uuid()')
            },
            conversation_id: {
              type: seql.UUID,
              allowNull: false,
              references: { model: 'conversations', key: 'id' },
              onDelete: 'CASCADE',
            },
            user_id: {
              type: seql.UUID,
              allowNull: false,
              references: { model: 'users', key: 'id' },
              onDelete: 'CASCADE',
            },
            unread_count: {
              type: seql.INTEGER,
              allowNull: false,
              defaultValue: 0,
            },
            created_at: {
              type: seql.DATE,
              allowNull: false,
              defaultValue: seql.literal('NOW()'),
            },
            updated_at: {
              type: seql.DATE,
              allowNull: false,
              defaultValue: seql.literal('NOW()'),
            },
          },
          { transaction }
        );

        await qi.addConstraint('unread_counters', {
          fields: ['conversation_id', 'user_id'],
          type: 'unique',
          name: 'unique_unread_counter_per_user_conversation',
          transaction,
        });

        await qi.addIndex('unread_counters', ['user_id'], { name: 'idx_unread_counters_user_id', transaction });
        await qi.addIndex('unread_counters', ['conversation_id'], { name: 'idx_unread_counters_conversation_id', transaction });
        // Non-negative check
        try {
          await qi.sequelize.query(
            'ALTER TABLE unread_counters ADD CONSTRAINT chk_unread_count_non_negative CHECK (unread_count >= 0);',
            { transaction }
          );
        } catch (e) {
          // ignore if exists
        }
      }

      // 3) Backfill messages.sequence using window function (only null/zero)
      // Guard: column may or may not exist
      try {
        const [[colCheck]] = await qi.sequelize.query(
          "SELECT 1 FROM information_schema.columns WHERE table_name='messages' AND column_name='sequence'",
          { transaction }
        );
        if (colCheck) {
          await qi.sequelize.query(
            `WITH numbered AS (
               SELECT id, row_number() OVER (PARTITION BY conversation_id ORDER BY created_at) AS rn
               FROM messages
             )
             UPDATE messages m
             SET sequence = n.rn
             FROM numbered n
             WHERE m.id = n.id
               AND (m.sequence IS NULL OR m.sequence = 0);`,
            { transaction }
          );
        }
      } catch (e) {
        // ignore backfill if column missing
      }

      // 4) Create GIN index for read_status JSONB
      try {
        await qi.sequelize.query(
          'CREATE INDEX IF NOT EXISTS idx_messages_read_status_gin ON messages USING GIN ((read_status::jsonb));',
          { transaction }
        );
      } catch (e) {
        // ignore
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    const qi = queryInterface;
    const transaction = await qi.sequelize.transaction();
    try {
      // Drop GIN index if exists
      try {
        await qi.sequelize.query('DROP INDEX IF EXISTS idx_messages_read_status_gin;', { transaction });
      } catch (e) {}

      // Keep unread_counters table to preserve data (no drop)
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
