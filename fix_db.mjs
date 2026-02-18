import { Sequelize, QueryTypes } from 'sequelize';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

dotenv.config({ path: join(__dirname, '.env.local') });

const sequelize = new Sequelize(
    process.env.MONEV_DB_NAME || 'monev',
    process.env.MONEV_DB_USER || 'postgres',
    process.env.MONEV_DB_PASSWORD || 'mengmonyet2025',
    {
        host: process.env.MONEV_DB_HOST || '10.0.8.42',
        port: parseInt(process.env.MONEV_DB_PORT || '5432'),
        dialect: 'postgres',
        logging: false,
    }
);

async function applyFixes() {
    const schemas = ['laporan_2023', 'dbref'];

    for (const schema of schemas) {
        console.log(`--- Applying fixes to ${schema}.upaya_harmonisasi ---`);
        try {
            // 1. Create sequence
            const seqName = `${schema}_upaya_harmonisasi_id_seq`;
            await sequelize.query(`CREATE SEQUENCE IF NOT EXISTS ${schema}.${seqName}`);

            // 2. Set default and type (int4)
            await sequelize.query(`ALTER TABLE ${schema}.upaya_harmonisasi ALTER COLUMN id SET DEFAULT nextval('${schema}.${seqName}')`);

            // 3. Sync sequence
            await sequelize.query(`SELECT setval('${schema}.${seqName}', (SELECT MAX(id) FROM ${schema}.upaya_harmonisasi))`);

            // 4. Add unique constraint for UPSERT
            // First check if it exists
            const constraints = await sequelize.query(
                "SELECT conname FROM pg_constraint WHERE conname = :conname",
                { replacements: { conname: `uq_${schema}_upaya_period_kanwil` }, type: QueryTypes.SELECT }
            );

            if (constraints.length === 0) {
                await sequelize.query(`ALTER TABLE ${schema}.upaya_harmonisasi ADD CONSTRAINT uq_${schema}_upaya_period_kanwil UNIQUE (kdkanwil, thang, semester)`);
                console.log(`Added unique constraint to ${schema}.upaya_harmonisasi`);
            } else {
                console.log(`Unique constraint already exists on ${schema}.upaya_harmonisasi`);
            }

            console.log(`Successfully fixed ${schema}.upaya_harmonisasi`);
        } catch (err) {
            console.error(`Error fixing ${schema}.upaya_harmonisasi:`, err.message);
        }
    }

    await sequelize.close();
}

applyFixes();
