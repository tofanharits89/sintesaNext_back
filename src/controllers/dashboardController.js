import logger from "../config/logger.js";
import sequelize from "../config/sequelize.js";
import { QueryTypes } from 'sequelize';

/**
 * Get dashboard quick statistics
 * Returns APBN-related metrics: Jumlah DIPA, Pagu APBN, Pagu DIPA, Realisasi, Blokir, Sisa Pagu DIPA
 */
export const getQuickStats = async (req, res) => {
  try {
    const { kanwil } = req.query;
    
    logger.info(`Fetching dashboard quick stats with kanwil filter: ${kanwil} for user ${req.user.id} (${req.user.username})`);
    
    // Build WHERE clause for kanwil filtering
    let whereClause = '';
    if (kanwil && kanwil !== 'all') {
      whereClause = `WHERE kd_kanwil = '${kanwil}'`;
    }

    // Test database connection first
     try {
       await sequelize.authenticate();
       logger.info('Database connection successful');
       
       // Check table structure
       const tableStructure = await sequelize.query(
         'DESCRIBE monev2025.pagu_real_detail_harian_dipa_apbn_2025',
         { type: QueryTypes.SELECT }
       );
       logger.info(`Table structure: ${JSON.stringify(tableStructure)}`);
     } catch (dbError) {
       logger.error(`Database connection failed: ${dbError.message}`);
       throw new Error('Database connection failed');
     }

    // Query for Jumlah DIPA (COUNT DISTINCT kdsatker)
    const jumlahDipaQuery = `
      SELECT COUNT(DISTINCT kdsatker) as count 
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025 
      ${whereClause}
    `;
    
    // Query for Pagu APBN (SUM of pagu_apbn)
    const paguApbnQuery = `
      SELECT COALESCE(SUM(pagu_apbn), 0) as total 
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025 
      ${whereClause}
    `;
    
    // Query for Pagu DIPA (SUM of pagu_dipa)
    const paguDipaQuery = `
      SELECT COALESCE(SUM(pagu_dipa), 0) as total 
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025 
      ${whereClause}
    `;
    
    // Query for Realisasi (sum of real1 through real12)
    const realisasiQuery = `
      SELECT COALESCE(SUM(real1 + real2 + real3 + real4 + real5 + real6 + real7 + real8 + real9 + real10 + real11 + real12), 0) as total 
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025 
      ${whereClause}
    `;
    
    // Query for Blokir (SUM of blokir)
    const blokirQuery = `
      SELECT COALESCE(SUM(blokir), 0) as total 
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025 
      ${whereClause}
    `;

    logger.info('Executing database queries...');

    // Execute all queries
    const [jumlahDipaResult] = await sequelize.query(jumlahDipaQuery, { type: QueryTypes.SELECT });
    logger.info(`Jumlah DIPA query result: ${JSON.stringify(jumlahDipaResult)}`);
    
    const [paguApbnResult] = await sequelize.query(paguApbnQuery, { type: QueryTypes.SELECT });
    logger.info(`Pagu APBN query result: ${JSON.stringify(paguApbnResult)}`);
    
    const [paguDipaResult] = await sequelize.query(paguDipaQuery, { type: QueryTypes.SELECT });
    logger.info(`Pagu DIPA query result: ${JSON.stringify(paguDipaResult)}`);
    
    const [realisasiResult] = await sequelize.query(realisasiQuery, { type: QueryTypes.SELECT });
    logger.info(`Realisasi query result: ${JSON.stringify(realisasiResult)}`);
    
    const [blokirResult] = await sequelize.query(blokirQuery, { type: QueryTypes.SELECT });
    logger.info(`Blokir query result: ${JSON.stringify(blokirResult)}`);

    // Calculate Sisa Pagu DIPA
    const paguDipa = parseInt(paguDipaResult.total) || 0;
    const realisasi = parseInt(realisasiResult.total) || 0;
    const blokir = parseInt(blokirResult.total) || 0;
    const sisaPaguDipa = paguDipa - realisasi - blokir;

    const quickStats = {
      jumlahDipa: parseInt(jumlahDipaResult.count) || 0,
      paguApbn: parseInt(paguApbnResult.total) || 0,
      paguDipa: paguDipa,
      realisasi: realisasi,
      blokir: blokir,
      sisaPaguDipa: sisaPaguDipa
    };

    logger.info(`Dashboard quick stats result: ${JSON.stringify(quickStats)}`);
    logger.info(`Dashboard quick stats requested by user ${req.user.id} (${req.user.username})`);
    
    res.json({
      success: true,
      data: quickStats
    });
  } catch (error) {
    logger.error(`Error fetching dashboard quick stats: ${error.message}`);
    logger.error(`Error stack: ${error.stack}`);
    
    // Return mock data as fallback
    const mockStats = {
      jumlahDipa: 1245,
      paguApbn: 1250000000000000,
      paguDipa: 1100000000000000,
      realisasi: 850000000000000,
      blokir: 45000000000000,
      sisaPaguDipa: 205000000000000
    };
    
    logger.warn('Returning mock data due to database error');
    
    res.json({
      success: true,
      data: mockStats,
      warning: 'Using mock data due to database connection issues'
    });
  }
};

/**
 * Get Realisasi per Jenis Belanja data for bar chart
 * Returns data grouped by Jenis Belanja (51, 52, 53, 57) with Pagu DIPA and Realisasi values
 */
export const getRealisasiPerJenisBelanja = async (req, res) => {
  try {
    const { kanwil } = req.query;
    
    logger.info(`Fetching Realisasi per Jenis Belanja with kanwil filter: ${kanwil} for user ${req.user.id} (${req.user.username})`);
    
    // Build WHERE clause for kanwil filtering
    let whereClause = 'WHERE kddept <> 999 and (LEFT(kdakun, 2)) IN (\'51\',\'52\',\'53\',\'57\')';
    if (kanwil && kanwil !== 'all') {
      whereClause += ` AND kd_kanwil = '${kanwil}'`;
    }

    // Test database connection first
    try {
      await sequelize.authenticate();
    } catch (dbError) {
      logger.error(`Database connection failed: ${dbError.message}`);
      throw new Error('Database connection failed');
    }

    // Query for Realisasi per Jenis Belanja
    const realisasiPerJenisBelanjaQuery = `
      SELECT 
        (LEFT(kdakun, 2)) AS jenis_belanja, 
        sum(pagu_dipa) AS pagu_dipa, 
        sum(real1+real2+real3+real4+real5+real6+real7+real8+real9+real10+real11+real12) AS realisasi 
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025 
      ${whereClause}
      GROUP BY (LEFT(kdakun, 2)) 
      ORDER BY kdakun ASC
    `;

    // Execute query
    const results = await sequelize.query(realisasiPerJenisBelanjaQuery, { type: QueryTypes.SELECT });

    // Map jenis_belanja codes to proper labels
    const jenisBelanjaLabels = {
      '51': '51 - Pegawai',
      '52': '52 - Barang', 
      '53': '53 - Modal',
      '57': '57 - Bansos'
    };

    // Transform data for bar chart format
    const chartData = results.map(item => ({
      jenis_belanja: item.jenis_belanja,
      label: jenisBelanjaLabels[item.jenis_belanja] || `Jenis ${item.jenis_belanja}`,
      pagu_dipa: parseInt(item.pagu_dipa) || 0,
      realisasi: parseInt(item.realisasi) || 0
    }));

    // Format for multiple bar chart
    const formattedData = {
      categories: chartData.map(item => item.label),
      series: [
        {
          name: 'Pagu DIPA',
          data: chartData.map(item => item.pagu_dipa)
        },
        {
          name: 'Realisasi',
          data: chartData.map(item => item.realisasi)
        }
      ],
      raw: chartData
    };
    
    logger.info(`Realisasi per Jenis Belanja data successfully retrieved for user ${req.user.id}`);
    
    res.json({
      success: true,
      data: formattedData
    });
  } catch (error) {
    logger.error(`Error fetching Realisasi per Jenis Belanja: ${error.message}`);
    logger.error(`Error stack: ${error.stack}`);
    
    // Return mock data as fallback
    const mockData = {
      categories: ['51 - Pegawai', '52 - Barang', '53 - Modal', '57 - Bansos'],
      series: [
        {
          name: 'Pagu DIPA',
          data: [450000000000000, 320000000000000, 280000000000000, 150000000000000]
        },
        {
          name: 'Realisasi', 
          data: [380000000000000, 250000000000000, 200000000000000, 120000000000000]
        }
      ],
      raw: [
        { jenis_belanja: '51', label: '51 - Pegawai', pagu_dipa: 450000000000000, realisasi: 380000000000000 },
        { jenis_belanja: '52', label: '52 - Barang', pagu_dipa: 320000000000000, realisasi: 250000000000000 },
        { jenis_belanja: '53', label: '53 - Modal', pagu_dipa: 280000000000000, realisasi: 200000000000000 },
        { jenis_belanja: '57', label: '57 - Bansos', pagu_dipa: 150000000000000, realisasi: 120000000000000 }
      ]
    };
    
    logger.error('Returning mock data for Realisasi per Jenis Belanja due to database error');
    
    res.json({
      success: true,
      data: mockData,
      warning: 'Using mock data due to database connection issues'
    });
  }
};