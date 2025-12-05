import sequelize from "../../../config/sequelize.js";
import { QueryTypes } from "sequelize";

export interface NadineSetting {
  username: string;
  password: string;
  otpkey: string;
  urlApi: string;
}

export async function getSettings(): Promise<NadineSetting> {
  try {
    const sql = `SELECT username, password, otpkey, urlApi FROM setting WHERE status = 'TRUE' LIMIT 1`;
    const result: any[] = (await sequelize.query(sql, { type: QueryTypes.SELECT })) as any[];
    if (!result || result.length === 0) throw new Error("Data setting tidak ditemukan");
    return result[0] as NadineSetting;
  } catch (error: any) {
    console.error("Error fetching settings:", error);
    throw error;
  }
}
