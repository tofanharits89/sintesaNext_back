const { Sequelize, QueryTypes } = require('sequelize');

const sequelizeMonev = new Sequelize('postgresql://postgres:postgres@localhost:5432/monev_db', {
  logging: false,
});

async function checkColumns() {
  try {
    const tables = ['a_mbg_penerima_2026', 'a_mbg_sppg_2026'];
    for (const table of tables) {
      const query = `
        SELECT column_name, data_type 
        FROM information_schema.columns 
        WHERE table_schema = 'data_bgn_2025' 
          AND table_name = '${table}'
        ORDER BY ordinal_position;
      `;
      const rows = await sequelizeMonev.query(query, { type: QueryTypes.SELECT });
      console.log(`Columns for ${table}:`, JSON.stringify(rows, null, 2));
    }
  } catch (err) {
    console.error(err);
  } finally {
    await sequelizeMonev.close();
  }
}

checkColumns();
