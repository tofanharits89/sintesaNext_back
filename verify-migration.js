#!/usr/bin/env node

import pg from 'pg';
import dotenv from 'dotenv';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

dotenv.config({ path: join(__dirname, '.env.local') });
dotenv.config();

const dbConfig = {
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  port: Number(process.env.DB_PORT || 5432),
};

async function verify() {
  const pool = new pg.Pool(dbConfig);
  try {
    // Check if the column exists
    const result = await pool.query(`
      SELECT column_name, data_type, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_name = 'sessions' AND column_name = 'csrfTokenVersion'
    `);

    if (result.rows.length > 0) {
      console.log('✅ Column csrfTokenVersion exists in sessions table');
      console.log('\n📋 Column Details:');
      console.log(`  Name: ${result.rows[0].column_name}`);
      console.log(`  Type: ${result.rows[0].data_type}`);
      console.log(`  Nullable: ${result.rows[0].is_nullable}`);
      console.log(`  Default: ${result.rows[0].column_default}`);
      
      // Check if index exists
      const indexResult = await pool.query(`
        SELECT indexname FROM pg_indexes 
        WHERE tablename = 'sessions' AND indexname = 'idx_sessions_csrf_token_version'
      `);
      
      if (indexResult.rows.length > 0) {
        console.log(`  Index: ✅ idx_sessions_csrf_token_version`);
      } else {
        console.log(`  Index: ❌ idx_sessions_csrf_token_version not found`);
      }
      
      // Check some sample values
      const sampleResult = await pool.query(`
        SELECT COUNT(*) as total_sessions,
               COUNT(csrfTokenVersion) as sessions_with_version,
               MIN(csrfTokenVersion) as min_version,
               MAX(csrfTokenVersion) as max_version
        FROM sessions
      `);
      
      console.log('\n📊 Session Statistics:');
      console.log(`  Total sessions: ${sampleResult.rows[0].total_sessions}`);
      console.log(`  Sessions with version: ${sampleResult.rows[0].sessions_with_version}`);
      console.log(`  Min version: ${sampleResult.rows[0].min_version}`);
      console.log(`  Max version: ${sampleResult.rows[0].max_version}`);
      
      console.log('\n✨ Migration verification complete!');
    } else {
      console.log('❌ Column csrfTokenVersion NOT found in sessions table');
      process.exit(1);
    }
  } catch (error) {
    console.error('❌ Verification failed:', error.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

verify();
