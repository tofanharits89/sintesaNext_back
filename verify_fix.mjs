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

async function verify() {
    const schema = 'laporan_2023';
    const table = `${schema}.upaya_harmonisasi`;

    try {
        console.log(`--- Verifying ${table} ---`);

        // 1. Try to insert a new record (thang=2026)
        const testPayload = {
            thang: '2026',
            semester: '1',
            kdkanwil: '99',
            nmkanwil: 'TEST KANWIL',
            upaya: 'test upaya initial'
        };

        console.log('Inserting new record...');
        await sequelize.query(
            `INSERT INTO ${table} (thang, semester, kdkanwil, nmkanwil, upaya, tgl_rekam)
       VALUES (:thang, :semester, :kdkanwil, :nmkanwil, :upaya, NOW())
       ON CONFLICT (kdkanwil, thang, semester)
       DO UPDATE SET
         nmkanwil = EXCLUDED.nmkanwil,
         upaya = EXCLUDED.upaya,
         tgl_rekam = EXCLUDED.tgl_rekam`,
            { replacements: testPayload, type: QueryTypes.INSERT }
        );

        let result = await sequelize.query(`SELECT * FROM ${table} WHERE thang = '2026' AND kdkanwil = '99'`, { type: QueryTypes.SELECT });
        console.log('Inserted Result:', result[0]);

        // 2. Try to update the same record
        console.log('\nUpdating the same record...');
        testPayload.upaya = 'test upaya updated';
        await sequelize.query(
            `INSERT INTO ${table} (thang, semester, kdkanwil, nmkanwil, upaya, tgl_rekam)
       VALUES (:thang, :semester, :kdkanwil, :nmkanwil, :upaya, NOW())
       ON CONFLICT (kdkanwil, thang, semester)
       DO UPDATE SET
         nmkanwil = EXCLUDED.nmkanwil,
         upaya = EXCLUDED.upaya,
         tgl_rekam = EXCLUDED.tgl_rekam`,
            { replacements: testPayload, type: QueryTypes.INSERT }
        );

        result = await sequelize.query(`SELECT * FROM ${table} WHERE thang = '2026' AND kdkanwil = '99'`, { type: QueryTypes.SELECT });
        console.log('Updated Result:', result[0]);

        // Cleanup
        await sequelize.query(`DELETE FROM ${table} WHERE thang = '2026' AND kdkanwil = '99'`);
        console.log('\nCleanup successful.');

    } catch (err) {
        console.error('Verification failed:', err.message);
    } finally {
        await sequelize.close();
    }
}

verify();
