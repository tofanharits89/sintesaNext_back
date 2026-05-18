import { RbacQueryService } from "../services/rbac-query.service";

describe("RbacQueryService", () => {
  let service: RbacQueryService;

  beforeEach(() => {
    service = new RbacQueryService();
  });

  describe("getRbacCondition", () => {
    it("should return null for super_admin", () => {
      const user = { id: "1", role: "super_admin" };
      const result = service.getRbacCondition(user);
      expect(result).toBeNull();
    });

    it("should return null for co_admin", () => {
      const user = { id: "1", role: "co_admin" };
      const result = service.getRbacCondition(user);
      expect(result).toBeNull();
    });

    it("should return null for kantor_pusat", () => {
      const user = { id: "1", role: "kantor_pusat" };
      const result = service.getRbacCondition(user);
      expect(result).toBeNull();
    });

    it("should return null for ditpa", () => {
      const user = { id: "1", role: "ditpa" };
      const result = service.getRbacCondition(user);
      expect(result).toBeNull();
    });

    it("should return clause for kanwil_djpb with kdkanwil", () => {
      const user = { id: "1", role: "kanwil_djpb", kdkanwil: "01" };
      const result = service.getRbacCondition(user);
      expect(result).toEqual({ clause: "main.kdkanwil = '01'" });
    });

    it("should return error for kanwil_djpb without kdkanwil", () => {
      const user = { id: "1", role: "kanwil_djpb" };
      const result = service.getRbacCondition(user);
      expect(result).toEqual({ error: "Missing kdkanwil for kanwil user" });
    });

    it("should return clause for kppn with kdkppn", () => {
      const user = { id: "1", role: "kppn", kdkppn: "001" };
      const result = service.getRbacCondition(user);
      expect(result).toEqual({ clause: "main.kdkppn = '001'" });
    });

    it("should return error for kppn without kdkppn", () => {
      const user = { id: "1", role: "kppn" };
      const result = service.getRbacCondition(user);
      expect(result).toEqual({ error: "Missing kdkppn for kppn user" });
    });

    it("should handle alternative field names", () => {
      const user1 = { id: "1", role: "kanwil_djpb", kdkanwil: "02" };
      const result1 = service.getRbacCondition(user1);
      expect(result1).toEqual({ clause: "main.kdkanwil = '02'" });

      const user2 = { id: "1", role: "kppn", kdkppn: "002" };
      const result2 = service.getRbacCondition(user2);
      expect(result2).toEqual({ clause: "main.kdkppn = '002'" });
    });
  });

  describe("applyRbacToQuery", () => {
    it("should not modify query for unrestricted roles", () => {
      const user = { id: "1", role: "super_admin" };
      const sql = "SELECT * FROM main";
      const result = service.applyRbacToQuery(sql, user);
      expect(result).toBe(sql);
    });

    it("should add WHERE clause when none exists", () => {
      const user = { id: "1", role: "kanwil_djpb", kdkanwil: "01" };
      const sql = "SELECT * FROM main";
      const result = service.applyRbacToQuery(sql, user);
      expect(result).toContain("WHERE (main.kdkanwil = '01')");
    });

    it("should add AND clause when WHERE exists", () => {
      const user = { id: "1", role: "kanwil_djpb", kdkanwil: "01" };
      const sql = "SELECT * FROM main WHERE active = true";
      const result = service.applyRbacToQuery(sql, user);
      expect(result).toContain("AND (main.kdkanwil = '01')");
    });

    it("should insert before GROUP BY", () => {
      const user = { id: "1", role: "kppn", kdkppn: "001" };
      const sql = "SELECT * FROM main GROUP BY id";
      const result = service.applyRbacToQuery(sql, user);
      expect(result).toMatch(/WHERE.*GROUP BY/);
    });

    it("should insert before ORDER BY", () => {
      const user = { id: "1", role: "kppn", kdkppn: "001" };
      const sql = "SELECT * FROM main ORDER BY id";
      const result = service.applyRbacToQuery(sql, user);
      expect(result).toMatch(/WHERE.*ORDER BY/);
    });

    it("should throw error for missing jurisdiction", () => {
      const user = { id: "1", role: "kanwil_djpb" };
      const sql = "SELECT * FROM main";
      expect(() => service.applyRbacToQuery(sql, user)).toThrow("Missing kdkanwil for kanwil user");
    });

    it("should quote RBAC column for pa_realisasi queries", () => {
      const user = { id: "1", role: "kanwil_djpb", kdkanwil: "01" };
      const sql = "SELECT main.RUPIAH FROM monev2026.pa_realisasi_2026 main";
      const result = service.applyRbacToQuery(sql, user);
      expect(result).toContain(`main."KDKANWIL" = '01'`);
    });
  });
});
