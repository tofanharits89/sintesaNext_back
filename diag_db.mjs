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

async function check() {
    try {
        const version = await sequelize.query(
            "SHOW server_version",
            { type: QueryTypes.SELECT }
        );
        console.log('Postgres Version:', version[0]);
    } catch (err) {
        console.error('CRITICAL ERROR:', err);
    } finally {
        await sequelize.close();
    }
}

check();
