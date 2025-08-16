import logger from '../config/logger.js';
import { User } from '../models/index.js';

/**
 * Initialize database with test users for MySQL
 */
export const initializeTestUsers = async () => {
  try {
    // Test user credentials
    const testUsers = [
      {
        username: 'superadmin',
        password: 'admin123',
        name: 'Super Administrator',
        email: 'superadmin@kemenkeu.go.id',
        role: 'super_admin',
      },
      {
        username: 'coadmin',
        password: 'admin123',
        name: 'Budi Santoso',
        email: 'coadmin@kemenkeu.go.id',
        role: 'co_admin',
      },
      {
        username: 'kantorpusat',
        password: 'user123',
        name: 'Siti Nurhaliza',
        email: 'kantorpusat@kemenkeu.go.id',
        role: 'kantor_pusat',
        limit_kode_ba: '015',
      },
      {
        username: 'kanwil',
        password: 'user123',
        name: 'Ahmad Fauzi',
        email: 'kanwil@kemenkeu.go.id',
        role: 'kanwil_djpb',
        kd_kanwil: '31',
        nm_kanwil: 'Kanwil DJPb Provinsi DKI Jakarta',
        limit_kode_ba: '015,042',
      },
      {
        username: 'kppn',
        password: 'user123',
        name: 'Dewi Lestari',
        email: 'kppn@kemenkeu.go.id',
        role: 'kppn',
        kd_kanwil: '31',
        nm_kanwil: 'Kanwil DJPb Provinsi DKI Jakarta',
        kd_kppn: '001',
        nm_kppn: 'KPPN Jakarta I',
        limit_kode_ba: '015',
      },
      {
        username: 'user',
        password: 'user123',
        name: 'Andi Wijaya',
        email: 'user@kemenkeu.go.id',
        role: 'lainnya',
      },
    ];

    // Check if users already exist
    const existingUsersCount = await User.count();
    
    if (existingUsersCount > 0) {
      logger.info(`Database already has ${existingUsersCount} users. Skipping test user creation.`);
      return true;
    }

    // Create test users (password will be hashed automatically by the model hook)
    for (const userData of testUsers) {
      try {
        await User.create({
          ...userData,
          status: 'active',
        });
        logger.info(`Test user created: ${userData.username}`);
      } catch (error) {
        if (error.name === 'SequelizeUniqueConstraintError') {
          logger.info(`User ${userData.username} already exists`);
        } else {
          logger.error(`Failed to create user ${userData.username}: ${error.message}`);
        }
      }
    }

    const finalCount = await User.count();
    logger.info(`Database initialized with ${finalCount} users`);
    return true;
  } catch (error) {
    logger.error(`Failed to initialize test users: ${error.message}`);
    return false;
  }
};
