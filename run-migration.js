import { default as sequelize } from './dist/config/sequelize.js';

async function createUnreadCountersTable() {
  try {
    console.log('Creating unread_counters table...');
    
    // Check if table exists
    const [results] = await sequelize.query(
      `SELECT COUNT(*) as count FROM information_schema.tables 
       WHERE table_schema = DATABASE() AND table_name = 'unread_counters'`
    );
    
    if (results[0].count > 0) {
      console.log('✅ unread_counters table already exists');
      return;
    }
    
    // Create the table
     await sequelize.query(`
       CREATE TABLE unread_counters (
         id CHAR(36) NOT NULL PRIMARY KEY DEFAULT (UUID()),
         conversation_id CHAR(36) NOT NULL,
         user_id CHAR(36) NOT NULL,
        unread_count INT NOT NULL DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY unique_unread_counter_per_user_conversation (conversation_id, user_id),
         KEY idx_unread_counters_user_id (user_id),
         KEY idx_unread_counters_conversation_id (conversation_id),
         CONSTRAINT chk_unread_count_non_negative CHECK (unread_count >= 0)
      )
    `);
    
    console.log('✅ unread_counters table created successfully');
    
  } catch (error) {
    console.error('❌ Failed to create unread_counters table:', error);
    throw error;
  } finally {
    await sequelize.close();
  }
}

createUnreadCountersTable();