#!/usr/bin/env node

import { SavedQuery, User } from '../src/models/index.js';
import sequelize from '../src/config/sequelize.js';
import logger from '../src/config/logger.js';

/**
 * Seed saved queries data for testing
 */
async function seedSavedQueries() {
  try {
    console.log('🌱 Starting saved queries seeding...');
    
    // Test database connection
    await sequelize.authenticate();
    console.log('✅ Database connection established');
    
    // Find test users
    const superAdmin = await User.findOne({ where: { username: 'superadmin' } });
    const coAdmin = await User.findOne({ where: { username: 'coadmin' } });
    const kantorPusat = await User.findOne({ where: { username: 'kantorpusat' } });
    
    if (!superAdmin || !coAdmin || !kantorPusat) {
      throw new Error('Test users not found. Please ensure users are seeded first.');
    }
    
    // Sample saved queries data
    const sampleQueries = [
      {
        name: 'Monthly Budget Report - All BA',
        description: 'Comprehensive monthly budget report covering all budget accounts',
        report_params: {
          tahun: '2024',
          tipeLaporan: 'bulanan',
          pembulatan: 'ribuan'
        },
        active_filters: ['kode_ba', 'jenis_belanja', 'bulan'],
        filter_values: {
          kode_ba: ['015', '042', '051'],
          jenis_belanja: ['51', '52', '53'],
          bulan: ['01', '02', '03']
        },
        user_id: superAdmin.id
      },
      {
        name: 'Quarterly Analysis - Capital Expenditure',
        description: 'Quarterly analysis focusing on capital expenditure trends',
        report_params: {
          tahun: '2024',
          tipeLaporan: 'triwulanan',
          pembulatan: 'jutaan'
        },
        active_filters: ['kode_ba', 'jenis_belanja'],
        filter_values: {
          kode_ba: ['015'],
          jenis_belanja: ['53', '54']
        },
        user_id: coAdmin.id
      },
      {
        name: 'Regional Budget Distribution',
        description: 'Budget distribution analysis by regional offices',
        report_params: {
          tahun: '2024',
          tipeLaporan: 'bulanan',
          pembulatan: 'jutaan'
        },
        active_filters: ['kode_ba', 'wilayah', 'kanwil'],
        filter_values: {
          kode_ba: ['015', '042'],
          wilayah: ['31', '32', '33'],
          kanwil: ['31', '32']
        },
        user_id: kantorPusat.id
      },
      {
        name: 'Personnel Expenditure Tracking',
        description: 'Monthly tracking of personnel-related expenditures',
        report_params: {
          tahun: '2024',
          tipeLaporan: 'bulanan',
          pembulatan: 'ribuan'
        },
        active_filters: ['kode_ba', 'jenis_belanja'],
        filter_values: {
          kode_ba: ['015'],
          jenis_belanja: ['51']
        },
        user_id: superAdmin.id
      },
      {
        name: 'Infrastructure Investment Report',
        description: 'Comprehensive report on infrastructure investment allocations',
        report_params: {
          tahun: '2024',
          tipeLaporan: 'tahunan',
          pembulatan: 'jutaan'
        },
        active_filters: ['kode_ba', 'jenis_belanja', 'program'],
        filter_values: {
          kode_ba: ['042', '051'],
          jenis_belanja: ['53', '54'],
          program: ['001', '002', '003']
        },
        user_id: coAdmin.id
      }
    ];
    
    // Clear existing sample data
    await SavedQuery.destroy({ 
      where: { 
        name: sampleQueries.map(q => q.name) 
      } 
    });
    
    // Insert sample queries
    const createdQueries = await SavedQuery.bulkCreate(sampleQueries, {
      validate: true,
      returning: true
    });
    
    console.log(`✅ Successfully seeded ${createdQueries.length} saved queries`);
    console.log('📊 Sample queries created:');
    
    createdQueries.forEach((query, index) => {
      console.log(`   ${index + 1}. ${query.name} (User: ${query.user_id})`);
    });
    
    console.log('🌱 Saved queries seeding completed successfully!');
    
  } catch (error) {
    console.error('❌ Saved queries seeding failed:', error.message);
    console.error('Stack trace:', error.stack);
    process.exit(1);
  } finally {
    await sequelize.close();
    console.log('🔌 Database connection closed');
  }
}

// Run seeding if this file is executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  seedSavedQueries();
}

export { seedSavedQueries };