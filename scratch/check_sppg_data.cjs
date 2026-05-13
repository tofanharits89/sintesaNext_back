const { Sequelize, QueryTypes } = require('sequelize');

const sequelizeMonev = new Sequelize('postgresql://postgres:postgres@localhost:5432/monev_db', {
  logging: false,
});

async function checkData() {
  try {
    const year = '2026';
    const query = `
      SELECT nmprov, tipe_sppg, SUM(nilai) as total_nilai
      FROM data_bgn_2025.a_mbg_sppg_${year}
      WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_sppg_${year})
      GROUP BY nmprov, tipe_sppg
      ORDER BY nmprov, total_nilai DESC
      LIMIT 20;
    `;
    const rows = await sequelizeMonev.query(query, { type: QueryTypes.SELECT });
    console.log('Rows:', JSON.stringify(rows, null, 2));
  } catch (err) {
    console.error(err);
  } finally {
    await sequelizeMonev.close();
  }
}

checkData();
