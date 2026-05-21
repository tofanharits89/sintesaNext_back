const Sequelize = require('sequelize');
require('dotenv').config({ path: '.env.local' });
const sequelize = new Sequelize(process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/postgres');
sequelize.query("SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'tkd25' AND table_name = 'detail_kmk_dau'").then(res => {
  console.log(res[0]);
  process.exit(0);
});
