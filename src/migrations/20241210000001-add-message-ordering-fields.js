/**
 * Migration to add message ordering and deduplication fields
 */

import sequelize from '../config/sequelize.js';
import { DataTypes, Op } from 'sequelize';

const migration = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();
    
    try {
      // Add new columns to messages table
      await queryInterface.addColumn('messages', 'sequence', {
        type: Sequelize.BIGINT,
        allowNull: false,
        defaultValue: 0,
        comment: 'Sequential number for message ordering within conversation'
      }, { transaction });

      await queryInterface.addColumn('messages', 'message_hash', {
        type: Sequelize.STRING(64),
        allowNull: true,
        comment: 'Hash for deduplication'
      }, { transaction });

      await queryInterface.addColumn('messages', 'client_timestamp', {
        type: Sequelize.DATE,
        allowNull: true,
        comment: 'Timestamp from client for ordering reference'
      }, { transaction });

      // Add indexes for performance
      await queryInterface.addIndex('messages', {
        fields: ['conversation_id', 'sequence'],
        name: 'idx_messages_conv_sequence',
        transaction
      });

      await queryInterface.addIndex('messages', {
        fields: ['message_hash'],
        name: 'idx_messages_hash',
        unique: true,
        where: {
          message_hash: {
            [Op.ne]: null
          }
        },
        transaction
      });

      // Populate sequence numbers for existing messages
      await queryInterface.sequelize.query(`
        SET @row_number = 0;
        SET @prev_conversation = '';
        
        UPDATE messages 
        SET sequence = (
          CASE 
            WHEN @prev_conversation = conversation_id THEN @row_number := @row_number + 1
            ELSE @row_number := 1 AND @prev_conversation := conversation_id
          END
        )
        ORDER BY conversation_id, created_at;
      `, { transaction });

      await transaction.commit();
      console.log('✅ Successfully added message ordering fields');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Failed to add message ordering fields:', error);
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();
    
    try {
      // Remove indexes
      await queryInterface.removeIndex('messages', 'idx_messages_conv_sequence', { transaction });
      await queryInterface.removeIndex('messages', 'idx_messages_hash', { transaction });

      // Remove columns
      await queryInterface.removeColumn('messages', 'sequence', { transaction });
      await queryInterface.removeColumn('messages', 'message_hash', { transaction });
      await queryInterface.removeColumn('messages', 'client_timestamp', { transaction });

      await transaction.commit();
      console.log('✅ Successfully removed message ordering fields');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Failed to remove message ordering fields:', error);
      throw error;
    }
  }
};

// Run migration if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
  console.log('🚀 Running message ordering fields migration...');
  
  try {
    await migration.up(sequelize.getQueryInterface(), DataTypes);
    console.log('✅ Migration completed successfully!');
    process.exit(0);
  } catch (error) {
    console.error('❌ Migration failed:', error);
    process.exit(1);
  }
}

export default migration;