import logger from "../config/logger.js";
import { User } from "../models/index.js";

/** Initialize database with test users for MySQL */
export const initializeTestUsers = async (): Promise<boolean> => {
  try {
    const testUsers: any[] = [
      { username: "superadmin", password: "admin123", name: "Super Administrator", email: "superadmin@kemenkeu.go.id", role: "super_admin" },
      { username: "coadmin", password: "admin123", name: "Budi Santoso", email: "coadmin@kemenkeu.go.id", role: "co_admin" },
      { username: "kantorpusat", password: "user123", name: "Siti Nurhaliza", email: "kantorpusat@kemenkeu.go.id", role: "kantor_pusat", limit_kode_ba: "015" },
      { username: "kanwil", password: "user123", name: "Ahmad Fauzi", email: "kanwil@kemenkeu.go.id", role: "kanwil_djpb", kd_kanwil: "31", nm_kanwil: "Kanwil DJPb Provinsi DKI Jakarta", limit_kode_ba: "015,042" },
      { username: "kppn", password: "user123", name: "Dewi Lestari", email: "kppn@kemenkeu.go.id", role: "kppn", kd_kanwil: "31", nm_kanwil: "Kanwil DJPb Provinsi DKI Jakarta", kd_kppn: "001", nm_kppn: "KPPN Jakarta I", limit_kode_ba: "015" },
      { username: "user", password: "user123", name: "Andi Wijaya", email: "user@kemenkeu.go.id", role: "lainnya" },
    ];

    const existingUsersCount = await (User as any).count();
    if (existingUsersCount > 0) {
      logger.info(`Database already has ${existingUsersCount} users. Skipping test user creation.`);
      return true;
    }

    for (const userData of testUsers) {
      try {
        await (User as any).create({ ...userData, status: "active" });
        logger.info(`Test user created: ${userData.username}`);
      } catch (error: any) {
        if (error?.name === "SequelizeUniqueConstraintError") {
          logger.info(`User ${userData.username} already exists`);
        } else {
          logger.error(`Failed to create user ${userData.username}: ${error?.message}`);
        }
      }
    }

    const finalCount = await (User as any).count();
    logger.info(`Database initialized with ${finalCount} users`);
    return true;
  } catch (error: any) {
    logger.error(`Failed to initialize test users: ${error?.message}`);
    return false;
  }
};

