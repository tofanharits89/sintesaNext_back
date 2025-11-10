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

async function check() {
  const pool = new pg.Pool(dbConfig);
  try {
    console.log('Database Config:');
    console.log(`  Host: ${dbConfig.host}`);
    console.log(`  User: ${dbConfig.user}`);
    console.log(`  Database: ${dbConfig.database}`);
    console.log(`  Port: ${dbConfig.port}\n`);

    // Check all tables
    const tables = await pool.query(`
      SELECT table_name, table_schema
      FROM information_schema.tables
      WHERE table_type = 'BASE TABLE'
      ORDER BY table_name
    `);

    console.log('📋 Tables in database:');
    tables.rows.forEach(row => {
      console.log(`  - ${row.table_schema}.${row.table_name}`);
    });

    console.log('\n🔍 Looking for sessions table...');
    
    // Try different schema possibilities
    const possibleSchemas = ['public', 'auth', 'user'];
    for (const schema of possibleSchemas) {
      try {
        const result = await pool.query(`
          SELECT column_name 
          FROM information_schema.columns 
          WHERE table_name = 'sessions' AND table_schema = $1
        `, [schema]);
        
        if (result.rows.length > 0) {
          console.log(`✅ Found sessions table in schema: ${schema}`);
          console.log(`   Columns: ${result.rows.map(r => r.column_name).join(', ')}`);
          
          // Check for csrfTokenVersion
          const hasColumn = result.rows.some(r => r.column_name === 'csrfTokenVersion');
          if (hasColumn) {
            console.log('   ✅ csrfTokenVersion column EXISTS');
          } else {
            console.log('   ❌ csrfTokenVersion column MISSING');
          }
          break;
        }
      } catch (e) {
        // Continue to next schema
      }
    }
  } catch (error) {
    console.error('❌ Error:', error.message);
  } finally {
    await pool.end();
  }
}

check();
