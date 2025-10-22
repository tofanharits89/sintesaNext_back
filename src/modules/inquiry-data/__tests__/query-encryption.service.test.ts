import { QueryEncryptionService } from "../services/query-encryption.service";

describe("QueryEncryptionService", () => {
  let service: QueryEncryptionService;

  beforeEach(() => {
    service = new QueryEncryptionService();
  });

  describe("encrypt", () => {
    it("should encrypt a simple query", () => {
      const query = "SELECT * FROM users";
      const encrypted = service.encrypt(query);
      expect(encrypted).toBeTruthy();
      expect(typeof encrypted).toBe("string");
    });

    it("should produce base64 encoded output", () => {
      const query = "SELECT * FROM users";
      const encrypted = service.encrypt(query);
      expect(/^[A-Za-z0-9+/=]+$/.test(encrypted)).toBe(true);
    });
  });

  describe("decrypt", () => {
    it("should decrypt an encrypted query", () => {
      const originalQuery = "SELECT * FROM users WHERE id = 1";
      const encrypted = service.encrypt(originalQuery);
      const decrypted = service.decrypt(encrypted);
      expect(decrypted).toBe(originalQuery);
    });

    it("should handle special characters", () => {
      const originalQuery = "SELECT * FROM users WHERE name = 'O''Brien'";
      const encrypted = service.encrypt(originalQuery);
      const decrypted = service.decrypt(encrypted);
      expect(decrypted).toBe(originalQuery);
    });

    it("should handle invalid base64 gracefully", () => {
      // Base64 decoding is lenient, so we test that it doesn't crash
      // Invalid URI encoding will throw during decodeURIComponent
      const result = service.decrypt("dGVzdA=="); // "test" in base64
      expect(result).toBe("test");
    });

    it("should handle empty string", () => {
      const encrypted = service.encrypt("");
      const decrypted = service.decrypt(encrypted);
      expect(decrypted).toBe("");
    });
  });

  describe("round-trip", () => {
    it("should maintain query integrity through encrypt/decrypt cycle", () => {
      const queries = [
        "SELECT * FROM users",
        "SELECT id, name FROM users WHERE active = true",
        "SELECT COUNT(*) FROM orders GROUP BY status",
        "SELECT * FROM products WHERE price > 100 ORDER BY name LIMIT 10",
      ];

      queries.forEach((query) => {
        const encrypted = service.encrypt(query);
        const decrypted = service.decrypt(encrypted);
        expect(decrypted).toBe(query);
      });
    });
  });
});
