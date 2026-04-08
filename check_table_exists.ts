import sequelizeMonev from "./src/config/sequelizeMonev.js";
import { QueryTypes } from "sequelize";

async function checkTable() {
  try {
    console.log("Checking if table laporan_2023.monev_kkp_satker exists...");
    
    const tableExists = await sequelizeMonev.query(`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = 'laporan_2023' 
        AND table_name = 'monev_kkp_satker'
      );
    `, { type: QueryTypes.SELECT });

    console.log("Table exists:", (tableExists[0] as any).exists);

    if ((tableExists[0] as any).exists) {
      const columns = await sequelizeMonev.query(`
        SELECT column_name, data_type 
        FROM information_schema.columns 
        WHERE table_schema = 'laporan_2023' 
        AND table_name = 'monev_kkp_satker';
      `, { type: QueryTypes.SELECT });
      console.log("Columns:", columns);
    } else {
      console.log("Table does not exist. We may need to create it.");
    }

  } catch (error) {
    console.error("Error checking table:", error);
  } finally {
    await sequelizeMonev.close();
  }
}

checkTable();
