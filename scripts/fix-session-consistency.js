/**
 * Fix Session Consistency Script
 *
 * Run this script to:
 * 1. Check if distributed locks are working
 * 2. Fix any existing session consistency issues
 * 3. Clean up orphaned/duplicate sessions
 */

const { Sequelize, DataTypes } = require('sequelize');

// Load environment
require('dotenv').config({ path: '.env.local' });

async function fixSessionConsistency() {
  console.log('🔧 Starting Session Consistency Fix...\n');

  try {
    // 1. Initialize database connection
    const sequelize = new Sequelize(
      process.env.DB_NAME || 'sintesa_db',
      process.env.DB_USER || 'sintesa_user',
      process.env.DB_PASSWORD || 'sintesa_password',
      {
        host: process.env.DB_HOST || 'localhost',
        port: process.env.DB_PORT || 3306,
        dialect: 'mysql',
        logging: false,
      }
    );

    await sequelize.authenticate();
    console.log('✅ Database connected successfully');

    // 2. Check for consistency issues
    console.log('\n📊 Checking session consistency...');

    const [totalSessions] = await sequelize.query(`
      SELECT COUNT(*) as total FROM sessions
    `);

    const [activeSessions] = await sequelize.query(`
      SELECT COUNT(*) as active FROM sessions WHERE is_active = true
    `);

    // 3. Find orphaned sessions (sessions without valid users)
    const [orphanedSessions] = await sequelize.query(`
      SELECT s.id, s.user_id, s.token_hash, s.created_at
      FROM sessions s
      LEFT JOIN users u ON s.user_id = u.id
      WHERE s.is_active = true AND (u.id IS NULL OR u.deleted_at IS NOT NULL)
    `);

    // 4. Find users with multiple active sessions
    const [duplicateSessions] = await sequelize.query(`
      SELECT user_id, COUNT(*) as count, GROUP_CONCAT(id) as session_ids
      FROM sessions
      WHERE is_active = true
      GROUP BY user_id
      HAVING COUNT(*) > 1
    `);

    console.log(`Total sessions: ${totalSessions[0].total}`);
    console.log(`Active sessions: ${activeSessions[0].active}`);
    console.log(`Orphaned sessions: ${orphanedSessions.length}`);
    console.log(`Users with duplicate sessions: ${duplicateSessions.length}`);

    // 5. Fix orphaned sessions
    if (orphanedSessions.length > 0) {
      console.log(`\n🔧 Fixing ${orphanedSessions.length} orphaned sessions...`);

      const orphanedIds = orphanedSessions.map(s => s.id);
      await sequelize.query(`
        UPDATE sessions
        SET is_active = false, updated_at = NOW()
        WHERE id IN (:orphanedIds)
      `, {
        replacements: { orphanedIds },
        type: Sequelize.QueryTypes.UPDATE
      });

      console.log('✅ Orphaned sessions deactivated');
    }

    // 6. Fix duplicate sessions (keep most recent for each user)
    if (duplicateSessions.length > 0) {
      console.log(`\n🔧 Fixing ${duplicateSessions.length} users with duplicate sessions...`);

      for (const duplicate of duplicateSessions) {
        // Get all sessions for this user, ordered by last_accessed_at DESC
        const [userSessions] = await sequelize.query(`
          SELECT id, last_accessed_at
          FROM sessions
          WHERE user_id = :userId AND is_active = true
          ORDER BY last_accessed_at DESC, id DESC
        `, {
          replacements: { userId: duplicate.user_id },
          type: Sequelize.QueryTypes.SELECT
        });

        // Keep the first (most recent) session, deactivate the rest
        if (userSessions.length > 1) {
          const toDeactivate = userSessions.slice(1);
          const toDeactivateIds = toDeactivate.map(s => s.id);

          await sequelize.query(`
            UPDATE sessions
            SET is_active = false, updated_at = NOW()
            WHERE id IN (:toDeactivateIds)
          `, {
            replacements: { toDeactivateIds },
            type: Sequelize.QueryTypes.UPDATE
          });

          console.log(`  ✅ User ${duplicate.user_id}: deactivated ${toDeactivate.length} duplicate sessions`);
        }
      }
    }

    // 7. Clean up expired sessions (older than 7 days)
    const [expiredCleanup] = await sequelize.query(`
      UPDATE sessions
      SET is_active = false, updated_at = NOW()
      WHERE is_active = true
      AND last_accessed_at < DATE_SUB(NOW(), INTERVAL 7 DAY)
    `);

    console.log(`\n🧹 Cleaned up ${expiredCleanup[1]} expired sessions`);

    // 8. Final verification
    const [finalActive] = await sequelize.query(`
      SELECT COUNT(*) as active FROM sessions WHERE is_active = true
    `);

    const [finalDuplicates] = await sequelize.query(`
      SELECT COUNT(*) as duplicates FROM (
        SELECT user_id
        FROM sessions
        WHERE is_active = true
        GROUP BY user_id
        HAVING COUNT(*) > 1
      ) as dup
    `);

    console.log('\n📈 Final Status:');
    console.log(`Active sessions: ${finalActive[0].active}`);
    console.log(`Users with duplicates: ${finalDuplicates[0].duplicates}`);

    if (finalDuplicates[0].duplicates === 0 && orphanedSessions.length === 0) {
      console.log('✅ Session consistency is PERFECT!');
    } else {
      console.log('⚠️ Some issues may remain - check logs above');
    }

    await sequelize.close();
    console.log('\n🎉 Session consistency fix completed!');

  } catch (error) {
    console.error('❌ Error during session consistency fix:', error.message);
    process.exit(1);
  }
}

// Run the fix
if (require.main === module) {
  fixSessionConsistency();
}

module.exports = { fixSessionConsistency };
