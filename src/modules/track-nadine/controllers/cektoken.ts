import { sequelizeNadine } from "../../../config/sequelize.js";
import { Transaction, QueryTypes } from "sequelize";

export async function getValidToken(): Promise<string | null> {
  const sql = `SELECT token, expiry FROM tokens WHERE expiry > NOW() LIMIT 1`;
  const rows: any[] = (await sequelizeNadine.query(sql, { type: QueryTypes.SELECT })) as any[];
  return rows && rows.length > 0 ? rows[0].token : null;
}

export async function saveToken(token: string, expiry: Date): Promise<void> {
  try {
    console.log("🗑️ Deleting old tokens...");
    await sequelizeNadine.query("DELETE FROM tokens");

    console.log("💾 Inserting new token with expiry:", expiry);
    // Get max id first, then insert with explicit id
    const [maxIdResult] = await sequelizeNadine.query(
      "SELECT COALESCE(MAX(id), 0) + 1 as next_id FROM tokens",
      { type: QueryTypes.SELECT },
    );
    const nextId = (maxIdResult as any).next_id;

    const [result] = await sequelizeNadine.query(
      "INSERT INTO tokens (id, token, expiry, created_at) VALUES ($1, $2, $3, NOW()) RETURNING id, token, expiry, created_at",
      {
        bind: [nextId, token, expiry],
        type: QueryTypes.INSERT,
      },
    );

    console.log("✅ Token saved successfully. Verifying...");
    const insertedRow = (result as any)?.[0];
    console.log({
      id: insertedRow?.id,
      tokenPreview: token.substring(0, 30) + "...",
      expiry: insertedRow?.expiry,
    });
  } catch (error: any) {
    console.error("❌ Error saving token to database:", error.message);
    console.error("Error details:", error);
    throw error;
    throw error;
  }
}

export async function updateToken(): Promise<Date | null> {
  try {
    const sql = `SELECT created_at FROM tokens LIMIT 1`;
    const rows: any[] = (await sequelizeNadine.query(sql, { type: QueryTypes.SELECT })) as any[];
    if (rows && rows.length > 0) return rows[0].created_at as Date;
    return null;
  } catch (error: any) {
    console.error("Error executing query:", error.message);
    throw error;
  }
}
