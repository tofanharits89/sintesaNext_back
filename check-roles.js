import { sequelizeNadine } from "./src/config/sequelize.js";
import { QueryTypes } from "sequelize";
import axios from "axios";

// Bypass SSL
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

async function run() {
  try {
    const sql = `SELECT token FROM tokens WHERE expiry > NOW() LIMIT 1`;
    const rows = await sequelizeNadine.query(sql, { type: QueryTypes.SELECT });
    const token = rows?.[0]?.token;

    if (!token) {
       console.log("No active token, please login first");
       process.exit(0);
    }
    
    // Try multiple possible endpoints to get roles
    const endpoints = [
      "https://service.kemenkeu.go.id/nadine-web/Auth/GetRole",
      "https://service.kemenkeu.go.id/nadine-web/Auth/ListRole",
      "https://service.kemenkeu.go.id/nadine-web/Auth/Roles",
      "https://service.kemenkeu.go.id/nadine-web/User/Roles",
      "https://service.kemenkeu.go.id/nadine-web/User/GetRole"
    ];

    for(const url of endpoints) {
        try {
            const resp = await axios.get(url, { headers: { Authorization: `Bearer ${token}` }});
            console.log(`Success on ${url}:`, JSON.stringify(resp.data).substring(0, 500));
            if (resp.data?.Data || Array.isArray(resp.data)) {
                 console.log("ROLES DATA FOUND: ", JSON.stringify(resp.data, null, 2));
                 process.exit(0);
            }
        } catch(e) {
            console.log(`Failed on ${url}:`, e?.response?.status);
        }
    }
    console.log("None of the standard endpoints worked.");
    process.exit(0);

  } catch(e) {
     console.error(e);
     process.exit(1);
  }
}

run();
