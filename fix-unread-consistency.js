/**
 * Fix Unread Count Database Consistency
 * This script identifies and fixes inconsistencies between unread_counters table and actual message status
 */

import mysql from 'mysql2/promise';
import crypto from 'crypto';

// Database connection
const dbConfig = {
  host: 'localhost',
  port: 3399,
  user: 'root',
  password: 'pdpsipa2025',
  database: 'v3_next'
};

let connection;

// Simple sync function to update unread counter
async function syncUnreadCount(conversationId, userId) {
  try {
    // Calculate actual unread count
    const [actualResult] = await connection.execute(
      `SELECT COUNT(*) as count FROM messages 
       WHERE conversation_id = ? AND recipient_id = ? AND is_read = 0 AND is_deleted = 0`,
      [conversationId, userId]
    );
    
    const actualCount = actualResult[0]?.count || 0;
    
    // Update or insert the counter
    await connection.execute(
      `INSERT INTO unread_counters (id, conversation_id, user_id, unread_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, NOW(), NOW())
       ON DUPLICATE KEY UPDATE 
       unread_count = VALUES(unread_count),
       updated_at = VALUES(updated_at)`,
      [crypto.randomUUID(), conversationId, userId, actualCount]
    );
    
    return true;
  } catch (error) {
    console.error(`Failed to sync unread count for ${userId}:`, error.message);
    return false;
  }
}

async function fixUnreadConsistency() {
  console.log('🔧 Starting Unread Count Consistency Fix...');
  
  try {
    // Connect to database
    connection = await mysql.createConnection(dbConfig);
    console.log('✅ Connected to database');
    
    // Step 1: Get all conversations with participants
    console.log('\n📊 Step 1: Analyzing conversations and participants...');
    const [conversations] = await connection.execute(`
      SELECT DISTINCT c.id as conversation_id, c.participant1_id, c.participant2_id
      FROM conversations c
      WHERE c.participant1_id IS NOT NULL AND c.participant2_id IS NOT NULL
      ORDER BY c.id
    `);
    
    console.log(`Found ${conversations.length} conversations to check`);
    
    // Step 2: Check current unread_counters vs actual message counts
    console.log('\n🔍 Step 2: Checking unread count consistency...');
    let inconsistencies = [];
    
    for (const conv of conversations) {
      const { conversation_id, participant1_id, participant2_id } = conv;
      
      // Check both participants
      for (const userId of [participant1_id, participant2_id]) {
        // Get current counter value
        const [counterResult] = await connection.execute(
          `SELECT unread_count FROM unread_counters 
           WHERE conversation_id = ? AND user_id = ?`,
          [conversation_id, userId]
        );
        
        const currentCounter = counterResult[0]?.unread_count || 0;
        
        // Get actual unread count from messages
        const [actualResult] = await connection.execute(
          `SELECT COUNT(*) as count FROM messages 
           WHERE conversation_id = ? AND recipient_id = ? AND is_read = 0 AND is_deleted = 0`,
          [conversation_id, userId]
        );
        
        const actualCount = actualResult[0]?.count || 0;
        
        if (currentCounter !== actualCount) {
          inconsistencies.push({
            conversation_id,
            user_id: userId,
            current_counter: currentCounter,
            actual_count: actualCount,
            difference: actualCount - currentCounter
          });
        }
      }
    }

    console.log(`   Found ${inconsistencies.length} inconsistencies:`);
    inconsistencies.forEach(inc => {
      console.log(`     🔸 User ${inc.user_id} in Conv ${inc.conversation_id}: Counter=${inc.current_counter}, Actual=${inc.actual_count}, Diff=${inc.difference}`);
    });
    
    if (inconsistencies.length === 0) {
      console.log('   ✅ No inconsistencies found! Database is consistent.');
      return;
    }
    
    // Step 3: Fix inconsistencies
    console.log('\n🔧 Step 3: Fixing inconsistencies...');
    let fixedCount = 0;
    
    for (const inc of inconsistencies) {
      const success = await syncUnreadCount(inc.conversation_id, inc.user_id);
      if (success) {
        fixedCount++;
        console.log(`   ✅ Fixed: User ${inc.user_id} in Conv ${inc.conversation_id}`);
      } else {
        console.log(`   ❌ Failed: User ${inc.user_id} in Conv ${inc.conversation_id}`);
      }
    }
    
    console.log(`\n📊 Summary: Fixed ${fixedCount}/${inconsistencies.length} inconsistencies`);
    
    // Step 4: Verify fixes
    console.log('\n✅ Step 4: Verifying fixes...');
    const [verifyResult] = await connection.execute(`
      SELECT COUNT(*) as count
      FROM unread_counters uc
      LEFT JOIN (
        SELECT 
          recipient_id as user_id,
          conversation_id,
          COUNT(*) as unread_count
        FROM messages 
        WHERE is_read = 0 AND is_deleted = 0
        GROUP BY recipient_id, conversation_id
      ) actual ON uc.user_id = actual.user_id AND uc.conversation_id = actual.conversation_id
      WHERE uc.unread_count != COALESCE(actual.unread_count, 0)
    `);
    
    const remainingCount = verifyResult[0]?.count || 0;
    
    if (remainingCount === 0) {
      console.log('   ✅ All inconsistencies have been resolved!');
    } else {
      console.log(`   ⚠️  ${remainingCount} inconsistencies still remain`);
    }
    
  } catch (error) {
    console.error('❌ Error during consistency fix:', error.message);
    console.error('Stack trace:', error.stack);
  } finally {
    if (connection) {
      await connection.end();
      console.log('🔌 Database connection closed');
    }
  }
}

// Run the fix
fixUnreadConsistency().catch(console.error);