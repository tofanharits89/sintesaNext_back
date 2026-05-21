const Sequelize = require('sequelize');
require('dotenv').config({ path: '.env.local' });
const sequelize = new Sequelize(process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/postgres');
sequelize.query("SELECT table_type FROM information_schema.tables WHERE table_schema = 'tkd25' AND table_name = 'rekap'").then(res => {
  console.log('table_type:', res[0]);
  if (res[0][0] && res[0][0].table_type === 'VIEW') {
    return sequelize.query("SELECT view_definition FROM information_schema.views WHERE table_schema = 'tkd25' AND table_name = 'rekap'");
  } else {
    process.exit(0);
  }
}).then(res => {
  if (res) console.log('view_def:', res[0][0].view_definition);
  process.exit(0);
}).catch(err => { console.error(err); process.exit(1); });
