import { sequelizeNadine } from "../../../config/sequelize.js";
import { Transaction, QueryTypes } from "sequelize";

export async function getValidToken(): Promise<string | null> {
  const sql = `SELECT token, expiry FROM tokens WHERE expiry > NOW() LIMIT 1`;
  const rows: any[] = (await sequelizeNadine.query(sql, { type: QueryTypes.SELECT })) as any[];
  return rows && rows.length > 0 ? rows[0].token : null;
}

export async function saveToken(token: string, expiry: Date): Promise<void> {
  const transaction: Transaction = await sequelizeNadine.transaction();
  try {
    console.log("🗑️ Deleting old tokens...");
    await sequelizeNadine.query("DELETE FROM tokens", { transaction });

    console.log("💾 Inserting new token with expiry:", expiry);
    await sequelizeNadine.query("INSERT INTO tokens (token, expiry) VALUES (:token, :expiry)", {
      replacements: { token, expiry },
      transaction,
    });

    await transaction.commit();
    console.log("✅ Token saved successfully. Verifying...");

    // Verify token was actually saved
    const verification: any[] = (await sequelizeNadine.query(
      "SELECT token, expiry FROM tokens WHERE token = :token",
      { replacements: { token }, type: QueryTypes.SELECT },
    )) as any[];

    if (verification && verification.length > 0) {
      console.log("✅ Verification successful - Token exists in database");
      console.log({
        tokenPreview: token.substring(0, 30) + "...",
        expiry: verification[0].expiry,
      });
    } else {
      console.error("⚠️ WARNING: Token verification failed - token not found after save!");
    }
  } catch (error: any) {
    await transaction.rollback();
    console.error("❌ Error saving token to database:", error.message);
    console.error("Error details:", error);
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
