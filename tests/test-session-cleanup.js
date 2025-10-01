/**
 * Test script to verify session cleanup behavior
 * This script helps debug why active sessions are being cleaned up
 */

import { SessionService } from '../src/services/sessionService.js';
import { socketCore } from '../src/socket/core/SocketCore.js';
import logger from '../src/config/logger.js';

async function testSessionCleanup() {
  try {
    console.log('\n=== Session Cleanup Test ===\n');
    
    // Check if SocketCore is available
    console.log('1. Checking SocketCore availability:');
    console.log('   - SocketCore instance:', !!socketCore);
    console.log('   - Socket.IO instance:', !!socketCore?.getIO());
    console.log('   - Connection Manager:', !!socketCore?.getConnectionManager());
    
    if (socketCore?.getConnectionManager()) {
      const stats = socketCore.getConnectionManager().getConnectionStats();
      console.log('   - Connection stats:', stats);
    }
    
    // Get current session stats
    console.log('\n2. Current session statistics:');
    const sessionStats = await SessionService.getSessionStats();
    console.log('   - Database sessions:', sessionStats.database);
    console.log('   - Cache stats:', sessionStats.cache);
    
    // Test the cleanup logic without actually cleaning
    console.log('\n3. Testing cleanup logic (dry run):');
    
    // Get potentially expired sessions (same logic as cleanup)
    const { Session, User } = await import('../src/models/index.js');
    const { Op } = await import('sequelize');
    const now = new Date();
    
    const potentiallyExpiredSessions = await Session.findAll({
      where: {
        [Op.or]: [
          { expires_at: { [Op.lt]: now } },
          {
            is_active: true,
            last_activity: {
              [Op.lt]: new Date(now.getTime() - 24 * 60 * 60 * 1000), // 24 hours ago
            },
          },
        ],
      },
      include: [
        {
          model: User,
          as: 'user',
          attributes: ['id', 'username', 'name'],
        },
      ],
      attributes: ['id', 'user_id', 'token_hash', 'expires_at', 'last_activity', 'is_active'],
    });
    
    console.log(`   - Found ${potentiallyExpiredSessions.length} potentially expired sessions`);
    
    if (potentiallyExpiredSessions.length > 0) {
      console.log('\n4. Analyzing each session:');
      
      for (const session of potentiallyExpiredSessions) {
        const hasActiveConnection = socketCore && socketCore.isUserConnected(session.user_id);
        const user = session.user || { username: 'unknown' };
        
        console.log(`   - Session ${session.id}:`);
        console.log(`     * User: ${user.username} (${session.user_id})`);
        console.log(`     * Last activity: ${session.last_activity}`);
        console.log(`     * Expires at: ${session.expires_at}`);
        console.log(`     * Is active: ${session.is_active}`);
        console.log(`     * Has socket connection: ${hasActiveConnection}`);
        console.log(`     * Would be: ${hasActiveConnection ? 'PROTECTED' : 'CLEANED'}`);
        console.log('');
      }
    }
    
    // Run actual cleanup and show results
    console.log('\n5. Running actual cleanup:');
    const cleanupResult = await SessionService.cleanupExpiredSessions();
    console.log(`   - Cleaned up ${cleanupResult.cleaned} sessions`);
    
    console.log('\n=== Test Complete ===\n');
    
  } catch (error) {
    console.error('Test failed:', error);
    logger.error('Session cleanup test failed:', error);
  }
}

// Run the test
testSessionCleanup().then(() => {
  console.log('Test completed');
  process.exit(0);
}).catch((error) => {
  console.error('Test error:', error);
  process.exit(1);
});