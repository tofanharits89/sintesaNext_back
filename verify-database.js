/**
 * Database Verification and Fix Script
 * Verifies that the messages table exists and has the correct schema
 */

import { Sequelize } from "sequelize";
import dotenv from "dotenv";

// Load environment
dotenv.config({ path: '.env.local' });

const sequelize = new Sequelize(
  process.env.DB_NAME,
  process.env.DB_USER,
  process.env.DB_PASSWORD,
  {
    host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT || '5432'),
    dialect: 'postgres',
    logging: (msg) => console.log(msg),
  }
);

async function verifyDatabase() {
  try {
    console.log('🔌 Connecting to database...');
    await sequelize.authenticate();
    console.log('✅ Connected successfully!\n');

    // Check if messages table exists
    console.log('📋 Checking messages table...');
    const [results] = await sequelize.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
      AND table_name = 'messages'
    `);

    if (results.length === 0) {
      console.log('❌ Messages table does NOT exist!');
      console.log('\n💡 Solution: The tables need to be created via Sequelize sync.');
      console.log('   Run: npm run dev:local');
      console.log('   This will call syncDatabase() in src/server.ts\n');
      return;
    }

    console.log('✅ Messages table exists!\n');

    // Check table schema
    console.log('📊 Checking table structure...');
    const [columns] = await sequelize.query(`
      SELECT column_name, data_type, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_name = 'messages'
      ORDER BY ordinal_position
    `);

    console.log('Messages table columns:');
    columns.forEach(col => {
      console.log(`  - ${col.column_name}: ${col.data_type} ${col.is_nullable === 'NO' ? '(NOT NULL)' : ''}`);
    });

    // Check for required columns
    const requiredColumns = ['id', 'conversation_id', 'sender_id', 'recipient_id', 'content', 'sequence'];
    const existingColumns = columns.map(c => c.column_name);
    const missingColumns = requiredColumns.filter(c => !existingColumns.includes(c));

    if (missingColumns.length > 0) {
      console.log('\n⚠️  Missing required columns:', missingColumns.join(', '));
      console.log('\n💡 Solution: Tables need to be recreated.');
      console.log('   This can happen due to model changes after initial sync.');
    } else {
      console.log('\n✅ All required columns present!\n');
    }

    // Test message creation
    console.log('🧪 Testing message creation...');
    try {
      await sequelize.query(`
        INSERT INTO messages (
          id, conversation_id, sender_id, recipient_id,
          content, sequence, sender_type, read_status
        ) VALUES (
          gen_random_uuid(),
          gen_random_uuid(),
          gen_random_uuid(),
          gen_random_uuid(),
          'Test message',
          1,
          'user',
          '{}'
        )
      `);
      console.log('✅ Test message creation successful!\n');

      // Clean up test message
      await sequelize.query(`
        DELETE FROM messages
        WHERE content = 'Test message'
      `);
      console.log('🧹 Cleaned up test message\n');

    } catch (error) {
      console.log('❌ Test message creation failed!');
      console.log('Error:', error.message);
      console.log('\n💡 This indicates a schema or constraint issue.');
    }

  } catch (error) {
    console.error('❌ Database verification failed:', error.message);
    process.exit(1);
  } finally {
    await sequelize.close();
  }
}

verifyDatabase();
