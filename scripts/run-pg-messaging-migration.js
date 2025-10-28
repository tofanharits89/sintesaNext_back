#!/usr/bin/env node
/**
 * Run the Postgres-safe messaging alignment migration directly.
 * - Loads ENV_FILE or defaults to .env.local
 * - Imports sequelize instance
 * - Dynamically imports the migration module and runs up()
 */

import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import dotenv from 'dotenv';
import { Sequelize } from 'sequelize';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load env (.env.local by default)
const envFile = process.env.ENV_FILE || '.env.local';
dotenv.config({ path: join(__dirname, '..', envFile) });

const migrationRel = '../src/migrations/20251028090000-pg-messaging-alignment.js';

async function run() {
  try {
    const sequelizeModule = await import('../dist/config/sequelize.js');
    const sequelize = sequelizeModule.default;

    // Ensure DB connectivity
    await sequelize.authenticate();
    console.log('Connected to DB. Running migration...');

    const migration = await import(migrationRel);
    const mod = migration.default || migration; // support CJS export

    if (!mod || typeof mod.up !== 'function') {
      throw new Error('Migration module does not export an up() function');
    }

    await mod.up(sequelize.getQueryInterface(), Sequelize);
    console.log('✅ Migration completed');
    process.exit(0);
  } catch (err) {
    console.error('❌ Migration failed:', err?.message || err);
    process.exit(1);
  }
}

run();
