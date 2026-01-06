const { Sequelize } = require('sequelize');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env.local') });

const sequelize = new Sequelize(
    process.env.MONEV_DB_NAME || 'monev',
    process.env.MONEV_DB_USER,
    process.env.MONEV_DB_PASSWORD,
    {
        host: process.env.MONEV_DB_HOST,
        port: process.env.MONEV_DB_PORT,
        dialect: 'postgres',
        logging: false
    }
);

async function addFileColumn() {
    try {
        await sequelize.query('ALTER TABLE ikpa.db_ikpa ADD COLUMN IF NOT EXISTS file VARCHAR(255)');
        console.log('Column "file" added or already exists in ikpa.db_ikpa');
    } catch (error) {
        console.error('Error adding column:', error.message);
    } finally {
        await sequelize.close();
    }
}

addFileColumn();
