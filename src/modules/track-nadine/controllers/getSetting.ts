import { sequelizeNadine } from "../../../config/sequelize.js";
import { QueryTypes } from "sequelize";

export interface NadineSetting {
  username: string;
  password: string;
  otpkey: string;
  urlApi: string;
}

export async function getSettings(): Promise<NadineSetting> {
  try {
    // Query ALL columns first to see table structure
    const sql = `SELECT * FROM setting WHERE LOWER(status) IN ('true','active','1') LIMIT 1`;
    const result: any[] = (await sequelizeNadine.query(sql, { type: QueryTypes.SELECT })) as any[];
    
    if (!result || result.length === 0) {
      throw new Error("Data setting tidak ditemukan di database");
    }

    const row = result[0];
    console.log("📋 Available columns in setting table:", Object.keys(row));
    
    // Map to expected interface - handle different possible column names
    const settings: NadineSetting = {
      username: row.username || row.user || row.Username || "",
      password: row.password || row.pass || row.Password || "",
      otpkey: row.otpkey || row.otp_key || row.otpKey || row.otp || "",
      urlApi: row.urlApi || row.urlapi || row.url_api || row.url || ""
    };

    console.log("✅ Settings loaded successfully");
    return settings;
  } catch (error: any) {
    console.error("❌ Error fetching settings:", error.message);
    throw error;
  }
}
