
const { Sequelize } = require('sequelize');
const dotenv = require('dotenv');
dotenv.config();

const sequelize = new Sequelize(
    process.env.MONEV_DB_NAME || "monev",
    process.env.MONEV_DB_USER || "postgres",
    process.env.MONEV_DB_PASSWORD || "password",
    {
        host: process.env.MONEV_DB_HOST || "localhost",
        port: process.env.MONEV_DB_PORT || 5432,
        dialect: "postgres",
        logging: false
    }
);

async function checkColumns() {
    try {
        const [results] = await sequelize.query(`
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_schema = 'ikpa' AND table_name = 'db_ikpa'
    `);
        console.log('Columns in ikpa.db_ikpa:', results.map(r => r.column_name).join(', '));
    } catch (error) {
        console.error('Error checking columns:', error.message);
    } finally {
        await sequelize.close();
    }
}

checkColumns();
