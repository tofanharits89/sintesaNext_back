import { SqlOptimizationService } from "../services/sql-optimization.service";

describe("SqlOptimizationService", () => {
  let service: SqlOptimizationService;

  beforeEach(() => {
    service = new SqlOptimizationService();
  });

  describe("optimizeForPostgreSQL", () => {
    it("should convert IFNULL to COALESCE", () => {
      const sql = "SELECT IFNULL(name, 'Unknown') FROM users";
      const result = service.optimizeForPostgreSQL(sql);
      expect(result).toContain("COALESCE(name, 'Unknown')");
      expect(result).not.toContain("IFNULL");
    });

    it("should convert NOW() to CURRENT_TIMESTAMP", () => {
      const sql = "SELECT * FROM users WHERE created_at > NOW()";
      const result = service.optimizeForPostgreSQL(sql);
      expect(result).toContain("CURRENT_TIMESTAMP");
      expect(result).not.toContain("NOW()");
    });

    it("should convert GROUP_CONCAT to STRING_AGG", () => {
      const sql = "SELECT GROUP_CONCAT(name) FROM users";
      const result = service.optimizeForPostgreSQL(sql);
      expect(result).toContain("STRING_AGG(name)");
      expect(result).not.toContain("GROUP_CONCAT");
    });

    it("should convert MySQL LIMIT offset syntax", () => {
      const sql = "SELECT * FROM users LIMIT 10, 20";
      const result = service.optimizeForPostgreSQL(sql);
      expect(result).toContain("LIMIT 20 OFFSET 10");
    });

    it("should convert CONVERT to CAST", () => {
      const sql = "SELECT CONVERT(VARCHAR, id) FROM users";
      const result = service.optimizeForPostgreSQL(sql);
      expect(result).toContain("CAST(");
      expect(result).not.toContain("CONVERT");
    });

    it("should convert SIGNED to bigint", () => {
      const sql = "SELECT CAST(value AS SIGNED) FROM data";
      const result = service.optimizeForPostgreSQL(sql);
      expect(result).toContain("AS bigint");
      expect(result).not.toContain("SIGNED");
    });

    it("should quote main alias columns for pa_realisasi queries", () => {
      const sql =
        "SELECT main.RUPIAH FROM monev2026.pa_realisasi_2026 main WHERE main.kddept = '015' AND main.kdunit = '01'";
      const result = service.optimizeForPostgreSQL(sql);
      expect(result).toContain('main."RUPIAH"');
      expect(result).toContain('main."KDDEPT"');
      expect(result).toContain('main."KDUNIT"');
    });
  });

  describe("stripTrailingOrderBy", () => {
    it("should remove ORDER BY at end of query", () => {
      const sql = "SELECT * FROM users ORDER BY name ASC";
      const result = service.stripTrailingOrderBy(sql);
      expect(result).toBe("SELECT * FROM users");
    });

    it("should handle complex ORDER BY", () => {
      const sql = "SELECT * FROM users ORDER BY name ASC, created_at DESC";
      const result = service.stripTrailingOrderBy(sql);
      expect(result).toBe("SELECT * FROM users");
    });

    it("should not modify query without ORDER BY", () => {
      const sql = "SELECT * FROM users WHERE active = true";
      const result = service.stripTrailingOrderBy(sql);
      expect(result).toBe(sql);
    });
  });
});
