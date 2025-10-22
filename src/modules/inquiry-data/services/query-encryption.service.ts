/**
 * Query Encryption Service
 * Handles encryption and decryption of SQL queries
 */

export class QueryEncryptionService {
  /**
   * Decrypt a base64-encoded query
   * @param encryptedQuery Base64-encoded query string
   * @returns Decrypted SQL query
   * @throws Error if decryption fails
   */
  decrypt(encryptedQuery: unknown): string {
    try {
      const decoded = Buffer.from(String(encryptedQuery), "base64").toString("utf8");
      return decodeURIComponent(decoded);
    } catch (err: any) {
      throw new Error("Invalid encrypted query format");
    }
  }

  /**
   * Encrypt a SQL query to base64
   * @param query SQL query string
   * @returns Base64-encoded query
   */
  encrypt(query: string): string {
    const encoded = encodeURIComponent(query);
    return Buffer.from(encoded, "utf8").toString("base64");
  }
}
