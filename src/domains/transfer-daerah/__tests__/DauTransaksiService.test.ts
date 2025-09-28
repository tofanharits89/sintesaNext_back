import { DauTransaksiService } from "../services/DauTransaksiService";
import { DauTransaksiRepository } from "../repositories/DauTransaksiRepository";

jest.mock("../repositories/DauTransaksiRepository");

describe("DauTransaksiService", () => {
  let service: DauTransaksiService;
  let mockRepository: jest.Mocked<DauTransaksiRepository>;

  beforeEach(() => {
    mockRepository = {
      findDauTransaksi: jest.fn(),
      createDauDetailTransaksi: jest.fn(),
      findDauRekapBulanan: jest.fn(),
      findDauRekapByPemda: jest.fn(),
    } as any;
    service = new DauTransaksiService(mockRepository);
  });

  describe("getDauTransaksi", () => {
    it("should return cached data on second call", async () => {
      const mockData = [{ id: 1, name: "test" }];
      mockRepository.findDauTransaksi.mockResolvedValue(mockData);

      const result1 = await service.getDauTransaksi({ thang: 2024 });
      const result2 = await service.getDauTransaksi({ thang: 2024 });

      expect(result1).toEqual(mockData);
      expect(result2).toEqual(mockData);
      expect(mockRepository.findDauTransaksi).toHaveBeenCalledTimes(1);
    });
  });

  describe("createDauDetailTransaksi", () => {
    it("should throw error for missing required fields", async () => {
      await expect(
        service.createDauDetailTransaksi({ thang: "2024" } as any)
      ).rejects.toThrow("Missing required fields: kdkppn, kdpemda");
    });

    it("should create successfully with valid data", async () => {
      const validData = { thang: "2024", kdkppn: "001", kdpemda: "001" };
      mockRepository.createDauDetailTransaksi.mockResolvedValue(undefined);

      await service.createDauDetailTransaksi(validData);

      expect(mockRepository.createDauDetailTransaksi).toHaveBeenCalledWith(validData);
    });
  });
});