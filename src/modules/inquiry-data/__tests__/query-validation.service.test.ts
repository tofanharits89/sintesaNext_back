import { QueryValidationService } from "../services/query-validation.service";

describe("QueryValidationService", () => {
  let service: QueryValidationService;

  beforeEach(() => {
    service = new QueryValidationService();
  });

  describe("validateQuery", () => {
    it("should allow valid SELECT queries", () => {
      const result = service.validateQuery("SELECT * FROM users");
      expect(result.isValid).toBe(true);
      expect(result.error).toBeUndefined();
    });

    it("should reject non-SELECT queries", () => {
      const queries = ["DELETE FROM users", "UPDATE users SET name = 'test'", "INSERT INTO users VALUES (1)"];
      queries.forEach((query) => {
        const result = service.validateQuery(query);
        expect(result.isValid).toBe(false);
        expect(result.error).toBe("Only SELECT queries are allowed");
      });
    });

    it("should reject queries with dangerous keywords", () => {
      const dangerousQueries = [
        "SELECT * FROM users WHERE 1=1 DROP TABLE users",
        "SELECT * FROM users WHERE id = 1 AND 1=1 DELETE FROM users",
        "SELECT * FROM users WHERE 1=1 INTO OUTFILE '/tmp/data.txt'",
        "SELECT * FROM users WHERE LOAD_FILE ('/etc/passwd') IS NOT NULL",
      ];

      dangerousQueries.forEach((query) => {
        const result = service.validateQuery(query);
        expect(result.isValid).toBe(false);
      });
    });
  });

  describe("validatePostgreSQLQuery", () => {
    it("should allow valid PostgreSQL SELECT queries", () => {
      const result = service.validatePostgreSQLQuery("SELECT * FROM public.users");
      expect(result.isValid).toBe(true);
    });

    it("should reject PostgreSQL system catalog access", () => {
      const queries = [
        "SELECT * FROM pg_catalog.pg_tables",
        "SELECT * FROM pg_user",
        "SELECT 'test'::regclass",
      ];

      queries.forEach((query) => {
        const result = service.validatePostgreSQLQuery(query);
        expect(result.isValid).toBe(false);
      });
    });

    it("should reject dangerous PostgreSQL keywords", () => {
      const result = service.validatePostgreSQLQuery("SELECT * FROM users; DROP TABLE users");
      expect(result.isValid).toBe(false);
    });
  });

  describe("hasLimitClause", () => {
    it("should detect LIMIT clause", () => {
      expect(service.hasLimitClause("SELECT * FROM users LIMIT 10")).toBe(true);
      expect(service.hasLimitClause("SELECT * FROM users limit 10")).toBe(true);
      expect(service.hasLimitClause("SELECT * FROM users LIMIT 10 OFFSET 5")).toBe(true);
    });

    it("should return false when no LIMIT clause", () => {
      expect(service.hasLimitClause("SELECT * FROM users")).toBe(false);
      expect(service.hasLimitClause("SELECT * FROM users WHERE id = 1")).toBe(false);
    });
  });
});
