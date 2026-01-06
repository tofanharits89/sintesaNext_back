const { Sequelize, DataTypes } = require('sequelize');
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

async function checkKppnNames() {
    try {
        const [results] = await sequelize.query('SELECT kdkppn, nmkppn, COUNT(*) FROM ikpa.db_ikpa GROUP BY kdkppn, nmkppn LIMIT 10');
        console.log('Results from db_ikpa:');
        console.table(results);
    } catch (error) {
        console.error('Error checking DB:', error.message);
    } finally {
        await sequelize.close();
    }
}

checkKppnNames();
