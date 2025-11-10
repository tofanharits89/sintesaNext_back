#!/usr/bin/env node

import pg from 'pg';
import dotenv from 'dotenv';
import { join } from 'path';

dotenv.config({ path: join(process.cwd(), '.env.local') });

const dbConfig = {
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  port: Number(process.env.DB_PORT || 5432),
};

async function test() {
  const pool = new pg.Pool(dbConfig);
  
  try {
    console.log('🔍 Testing session creation with csrfTokenVersion...\n');
    
    // Test query with the correct column name
    const testQuery = `
      INSERT INTO "sessions" (
        "id", "sid", "user_id", "role", "remember_me", 
        "csrfTokenVersion", "created_at", "last_activity", 
        "expires_at", "absolute_expires_at", "updated_at"
      ) VALUES (
        gen_random_uuid(),
        gen_random_uuid()::text,
        (SELECT id FROM "users" LIMIT 1),
        'super_admin',
        false,
        1,
        NOW(),
        NOW(),
        NOW() + INTERVAL '8 hours',
        extract(epoch from (NOW() + INTERVAL '8 hours')) * 1000,
        NOW()
      ) RETURNING "id", "csrfTokenVersion"
    `;
    
    try {
      const result = await pool.query(testQuery);
      console.log('✅ Test session created successfully!');
      console.log(`   Session ID: ${result.rows[0].id}`);
      console.log(`   CSRF Version: ${result.rows[0].csrfTokenVersion}`);
      
      // Clean up test session
      await pool.query('DELETE FROM "sessions" WHERE id = $1', [result.rows[0].id]);
      console.log('✅ Test session cleaned up\n');
      
      console.log('✨ Session creation with csrfTokenVersion works correctly!');
    } catch (error) {
      console.error('❌ Test session creation failed:', error.message);
      throw error;
    }
  } catch (error) {
    console.error('❌ Test failed:', error.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

test();
