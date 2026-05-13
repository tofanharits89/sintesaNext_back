const { Sequelize, QueryTypes } = require('sequelize');

const sequelizeMonev = new Sequelize('postgresql://postgres:postgres@localhost:5432/monev_db', {
  logging: false,
});

async function checkColumns() {
  try {
    const query = `
      SELECT column_name, data_type 
      FROM information_schema.columns 
      WHERE table_schema = 'data_bgn_2025' 
        AND table_name = 'a_mbg_sppg_2026'
      ORDER BY ordinal_position;
    `;
    const rows = await sequelizeMonev.query(query, { type: QueryTypes.SELECT });
    console.log('Columns:', JSON.stringify(rows, null, 2));
    
    const sample = `SELECT * FROM data_bgn_2025.a_mbg_sppg_2026 LIMIT 5;`;
    const data = await sequelizeMonev.query(sample, { type: QueryTypes.SELECT });
    console.log('Sample Data:', JSON.stringify(data, null, 2));
    
  } catch (err) {
    console.error(err);
  } finally {
    await sequelizeMonev.close();
  }
}

checkColumns();
