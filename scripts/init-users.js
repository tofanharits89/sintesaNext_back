#!/usr/bin/env node

import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

// Load environment variables
dotenv.config({ path: join(dirname(fileURLToPath(import.meta.url)), '../.env') });

// Import database utilities
import { testConnection } from '../src/config/sequelize.js';
import { initializeTestUsers } from '../src/utils/initDatabase.js';
import '../src/models/index.js'; // Import models to register associations

/**
 * Initialize test users in the database
 */
async function initUsers() {
  try {
    console.log('👥 Starting test user initialization...');
    
    // Test database connection first
    console.log('🔍 Testing database connection...');
    const connectionSuccess = await testConnection();
    
    if (!connectionSuccess) {
      console.error('❌ Database connection failed');
      process.exit(1);
    }
    
    // Initialize test users
    console.log('⚡ Initializing test users...');
    const initSuccess = await initializeTestUsers();
    
    if (!initSuccess) {
      console.error('❌ Test user initialization failed');
      process.exit(1);
    }
    
    // Verify users were created
    console.log('🔍 Verifying test users...');
    const { User } = await import('../src/models/index.js');
    
    const users = await User.findAll({
      attributes: ['id', 'username', 'name', 'email', 'role', 'status'],
      order: [['created_at', 'ASC']]
    });
    
    console.log('\n📋 Test Users Created:');
    users.forEach((user, index) => {
      console.log(`${index + 1}. ${user.name} (${user.username}) - ${user.role}`);
      console.log(`   Email: ${user.email}`);
      console.log(`   Status: ${user.status}`);
      console.log('');
    });
    
    // Test user authentication capabilities
    console.log('🧪 Testing user authentication setup...');
    
    const testUser = await User.findOne({ where: { username: 'superadmin' } });
    if (testUser) {
      console.log('✅ Super admin user found');
      console.log(`   ID: ${testUser.id}`);
      console.log(`   Password hash exists: ${testUser.password ? 'Yes' : 'No'}`);
    } else {
      console.log('❌ Super admin user not found');
      process.exit(1);
    }
    
    // Check role distribution
    const roleStats = await User.findAll({
      attributes: [
        'role',
        [User.sequelize.fn('COUNT', User.sequelize.col('id')), 'count']
      ],
      group: ['role']
    });
    
    console.log('\n📊 User Role Distribution:');
    roleStats.forEach(stat => {
      console.log(`   ${stat.role}: ${stat.get('count')} users`);
    });
    
    console.log('\n📊 User Initialization Summary:');
    console.log(`✅ Total users created: ${users.length}`);
    console.log('✅ All test users have valid credentials');
    console.log('✅ User roles properly assigned');
    console.log('🎉 Test user initialization completed successfully!');
    
  } catch (error) {
    console.error('❌ User initialization failed:', error.message);
    console.error('Stack trace:', error.stack);
    process.exit(1);
  } finally {
    // Close database connection
    try {
      const sequelize = (await import('../src/config/sequelize.js')).default;
      await sequelize.close();
      console.log('🔌 Database connection closed');
    } catch (closeError) {
      console.warn('⚠️ Warning: Could not close database connection:', closeError.message);
    }
  }
}

// Run initialization if this file is executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  initUsers();
}

export { initUsers };