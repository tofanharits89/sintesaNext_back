import sequelize from "../../../config/sequelize.js";
import { Transaction, QueryTypes } from "sequelize";

export async function getValidToken(): Promise<string | null> {
  const sql = `SELECT token, expiry FROM data_nadine.tokens WHERE expiry > NOW() LIMIT 1`;
  const rows: any[] = (await sequelize.query(sql, { type: QueryTypes.SELECT })) as any[];
  return rows && rows.length > 0 ? rows[0].token : null;
}

export async function saveToken(token: string, expiry: Date): Promise<void> {
  const transaction: Transaction = await sequelize.transaction();
  try {
    await sequelize.query("DELETE FROM data_nadine.tokens", { transaction });
    await sequelize.query(
      "INSERT INTO data_nadine.tokens (token, expiry) VALUES (:token, :expiry)",
      { replacements: { token, expiry }, transaction },
    );
    await transaction.commit();
    // console.log("Token baru berhasil disimpan.");
  } catch (error: any) {
    await transaction.rollback();
    console.error("Error saving token to database:", error.message);
    throw error;
  }
}

export async function updateToken(): Promise<Date | null> {
  try {
    const sql = `SELECT created_at FROM data_nadine.tokens LIMIT 1`;
    const rows: any[] = (await sequelize.query(sql, { type: QueryTypes.SELECT })) as any[];
    if (rows && rows.length > 0) return rows[0].created_at as Date;
    return null;
  } catch (error: any) {
    console.error("Error executing query:", error.message);
    throw error;
  }
}
