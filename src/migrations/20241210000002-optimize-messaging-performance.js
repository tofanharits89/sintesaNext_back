/**
 * Migration: Optimize messaging performance with better indexes and constraints
 * This migration adds optimized indexes for unread counts and conversation ordering
 */

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();
    
    try {
      // Add optimized indexes for conversations table
      await queryInterface.addIndex('conversations', ['last_message_at'], {
        name: 'idx_conversations_last_message_at_desc',
        order: [['last_message_at', 'DESC']],
        transaction
      });

      // Add composite index for conversation participants lookup
      await queryInterface.addIndex('conversation_participants', ['user_id', 'conversation_id'], {
        name: 'idx_conv_participants_user_conv',
        transaction
      });

      // Add optimized indexes for messages table for unread count queries
      await queryInterface.addIndex('messages', ['recipient_id', 'conversation_id', 'created_at'], {
        name: 'idx_messages_recipient_conv_created',
        transaction
      });

      // Add index for JSON field queries (MySQL 5.7+)
      try {
        await queryInterface.sequelize.query(
          `CREATE INDEX idx_messages_read_status_json ON messages ((CAST(read_status AS JSON)))`,
          { transaction }
        );
      } catch (error) {
        console.log('JSON index creation skipped (MySQL version may not support it):', error.message);
      }

      // Ensure unread_counters table exists with proper structure
      const tableExists = await queryInterface.sequelize.query(
        `SELECT COUNT(*) as count FROM information_schema.tables 
         WHERE table_schema = DATABASE() AND table_name = 'unread_counters'`,
        { type: Sequelize.QueryTypes.SELECT, transaction }
      );

      if (tableExists[0].count === 0) {
        // Create unread_counters table
        await queryInterface.createTable('unread_counters', {
          id: {
            type: Sequelize.UUID,
            defaultValue: Sequelize.UUIDV4,
            primaryKey: true,
          },
          conversation_id: {
            type: Sequelize.UUID,
            allowNull: false,
            references: {
              model: 'conversations',
              key: 'id',
            },
            onDelete: 'CASCADE',
          },
          user_id: {
            type: Sequelize.UUID,
            allowNull: false,
            references: {
              model: 'users',
              key: 'id',
            },
            onDelete: 'CASCADE',
          },
          unread_count: {
            type: Sequelize.INTEGER,
            allowNull: false,
            defaultValue: 0,
          },
          created_at: {
            type: Sequelize.DATE,
            allowNull: false,
            defaultValue: Sequelize.NOW,
          },
          updated_at: {
            type: Sequelize.DATE,
            allowNull: false,
            defaultValue: Sequelize.NOW,
          },
        }, { transaction });

        // Add unique constraint and indexes for unread_counters
        await queryInterface.addConstraint('unread_counters', {
          fields: ['conversation_id', 'user_id'],
          type: 'unique',
          name: 'unique_unread_counter_per_user_conversation',
          transaction
        });

        await queryInterface.addIndex('unread_counters', ['user_id'], {
          name: 'idx_unread_counters_user_id',
          transaction
        });

        await queryInterface.addIndex('unread_counters', ['conversation_id'], {
          name: 'idx_unread_counters_conversation_id',
          transaction
        });
      }

      // Add check constraint to ensure unread_count is non-negative
      try {
        await queryInterface.sequelize.query(
          `ALTER TABLE unread_counters ADD CONSTRAINT chk_unread_count_non_negative 
           CHECK (unread_count >= 0)`,
          { transaction }
        );
      } catch (error) {
        console.log('Check constraint creation skipped (may already exist):', error.message);
      }

      await transaction.commit();
      console.log('✅ Messaging performance optimization migration completed successfully');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Messaging performance optimization migration failed:', error);
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();
    
    try {
      // Remove indexes
      await queryInterface.removeIndex('conversations', 'idx_conversations_last_message_at_desc', { transaction });
      await queryInterface.removeIndex('conversation_participants', 'idx_conv_participants_user_conv', { transaction });
      await queryInterface.removeIndex('messages', 'idx_messages_recipient_conv_created', { transaction });
      
      try {
        await queryInterface.sequelize.query(
          `DROP INDEX idx_messages_read_status_json ON messages`,
          { transaction }
        );
      } catch (error) {
        console.log('JSON index removal skipped:', error.message);
      }

      // Remove check constraint
      try {
        await queryInterface.sequelize.query(
          `ALTER TABLE unread_counters DROP CONSTRAINT chk_unread_count_non_negative`,
          { transaction }
        );
      } catch (error) {
        console.log('Check constraint removal skipped:', error.message);
      }

      // Note: We don't drop the unread_counters table in rollback to preserve data
      // Only remove indexes
      try {
        await queryInterface.removeIndex('unread_counters', 'idx_unread_counters_user_id', { transaction });
        await queryInterface.removeIndex('unread_counters', 'idx_unread_counters_conversation_id', { transaction });
        await queryInterface.removeConstraint('unread_counters', 'unique_unread_counter_per_user_conversation', { transaction });
      } catch (error) {
        console.log('Unread counters index removal skipped:', error.message);
      }

      await transaction.commit();
      console.log('✅ Messaging performance optimization rollback completed');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Messaging performance optimization rollback failed:', error);
      throw error;
    }
  }
};