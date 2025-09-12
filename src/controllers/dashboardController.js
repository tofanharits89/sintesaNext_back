import logger from "../config/logger.js";
import sequelize from "../config/sequelize.js";
import { QueryTypes } from "sequelize";
import { dashboardCache } from "../services/redisCache.js";

// TTL helper aligned with 07:05 Asia/Jakarta (00:05 UTC)
const secondsUntilNextJakartaRollover = (bufferMinutes = 5) => {
  const now = new Date();
  const today005Utc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, bufferMinutes, 0, 0),
  );
  const next = now < today005Utc ? today005Utc : new Date(today005Utc.getTime() + 24 * 3600 * 1000);
  return Math.max(60, Math.floor((next.getTime() - now.getTime()) / 1000));
};

/**
 * Get dashboard quick statistics
 * Returns APBN-related metrics: Jumlah DIPA, Pagu APBN, Pagu DIPA, Realisasi, Blokir, Sisa Pagu DIPA
 */
export const getQuickStats = async (req, res) => {
  try {
    const { kanwil } = req.query;

    logger.info(
      `Fetching quick stats with kanwil filter: ${kanwil} for user ${req.user.id} (${req.user.username})`,
    );

    // Generate cache key based on kanwil filter
    const cacheKey = `quickStats_${kanwil || "all"}`;

    // Check if data exists in cache
    const cachedData = await dashboardCache.get(cacheKey);
    if (cachedData) {
      logger.info(`Returning cached quick stats data for kanwil: ${kanwil}`);
      return res.json({
        success: true,
        data: cachedData,
        cached: true,
      });
    }

    // Build WHERE clause for kanwil filtering
    let whereClause = "WHERE kddept <> 999";
    if (kanwil && kanwil !== "all") {
      whereClause += ` AND kd_kanwil = '${kanwil}'`;
    }

    // Test database connection first
    try {
      await sequelize.authenticate();
      logger.info("Database connection successful");

      // Check table structure
      const tableStructure = await sequelize.query(
        "DESCRIBE monev2025.pagu_real_detail_harian_dipa_apbn_2025",
        { type: QueryTypes.SELECT },
      );
      logger.info(`Table structure: ${JSON.stringify(tableStructure)}`);
    } catch (dbError) {
      logger.error(`Database connection failed: ${dbError.message}`);
      throw new Error("Database connection failed");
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

    logger.info("Executing database queries...");

    // Execute all queries
    const [jumlahDipaResult] = await sequelize.query(jumlahDipaQuery, {
      type: QueryTypes.SELECT,
    });
    logger.info(`Jumlah DIPA query result: ${JSON.stringify(jumlahDipaResult)}`);

    const [paguApbnResult] = await sequelize.query(paguApbnQuery, {
      type: QueryTypes.SELECT,
    });
    logger.info(`Pagu APBN query result: ${JSON.stringify(paguApbnResult)}`);

    const [paguDipaResult] = await sequelize.query(paguDipaQuery, {
      type: QueryTypes.SELECT,
    });
    logger.info(`Pagu DIPA query result: ${JSON.stringify(paguDipaResult)}`);

    const [realisasiResult] = await sequelize.query(realisasiQuery, {
      type: QueryTypes.SELECT,
    });
    logger.info(`Realisasi query result: ${JSON.stringify(realisasiResult)}`);

    const [blokirResult] = await sequelize.query(blokirQuery, {
      type: QueryTypes.SELECT,
    });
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
      sisaPaguDipa: sisaPaguDipa,
    };

    logger.info(`Dashboard quick stats result: ${JSON.stringify(quickStats)}`);
    logger.info(`Dashboard quick stats requested by user ${req.user.id} (${req.user.username})`);

    // Cache the data for future requests
    await dashboardCache.set(cacheKey, quickStats, secondsUntilNextJakartaRollover(5));
    logger.info(`Quick stats data cached with key: ${cacheKey}`);

    res.json({
      success: true,
      data: quickStats,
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
      sisaPaguDipa: 205000000000000,
    };

    logger.warn("Returning mock data due to database error");

    res.json({
      success: true,
      data: mockStats,
      warning: "Using mock data due to database connection issues",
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

    logger.info(
      `Fetching Realisasi per Jenis Belanja with kanwil filter: ${kanwil} for user ${req.user.id} (${req.user.username})`,
    );

    // Generate cache key based on kanwil filter
    const cacheKey = `realisasiPerJenisBelanja_${kanwil || "all"}`;

    // Check if data exists in cache
    const cachedData = await dashboardCache.get(cacheKey);
    if (cachedData) {
      logger.info(`Returning cached Realisasi per Jenis Belanja data for kanwil: ${kanwil}`);
      return res.json({
        success: true,
        data: cachedData,
        cached: true,
      });
    }

    // Build WHERE clause for kanwil filtering
    let whereClause = "WHERE kddept <> 999 and (LEFT(kdakun, 2)) IN ('51','52','53','57')";
    if (kanwil && kanwil !== "all") {
      whereClause += ` AND kd_kanwil = '${kanwil}'`;
    }

    // Test database connection first
    try {
      await sequelize.authenticate();
    } catch (dbError) {
      logger.error(`Database connection failed: ${dbError.message}`);
      throw new Error("Database connection failed");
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
      ORDER BY (LEFT(kdakun, 2)) ASC
    `;

    // Execute query
    const results = await sequelize.query(realisasiPerJenisBelanjaQuery, {
      type: QueryTypes.SELECT,
    });

    // Map jenis_belanja codes to proper labels
    const jenisBelanjaLabels = {
      51: "51 - Pegawai",
      52: "52 - Barang",
      53: "53 - Modal",
      57: "57 - Bansos",
    };

    // Transform data for bar chart format
    const chartData = results.map((item) => ({
      jenis_belanja: item.jenis_belanja,
      label: jenisBelanjaLabels[item.jenis_belanja] || `Jenis ${item.jenis_belanja}`,
      pagu_dipa: parseFloat(item.pagu_dipa) || 0,
      realisasi: parseFloat(item.realisasi) || 0,
    }));

    // Format for multiple bar chart
    const formattedData = {
      categories: chartData.map((item) => item.label),
      series: [
        {
          name: "Pagu DIPA",
          data: chartData.map((item) => item.pagu_dipa),
        },
        {
          name: "Realisasi",
          data: chartData.map((item) => item.realisasi),
        },
      ],
      raw: chartData,
    };

    logger.info(`Realisasi per Jenis Belanja data successfully retrieved for user ${req.user.id}`);

    // Cache the data for future requests
    await dashboardCache.set(cacheKey, formattedData, secondsUntilNextJakartaRollover(5));
    logger.info(`Realisasi per Jenis Belanja data cached with key: ${cacheKey}`);

    res.json({
      success: true,
      data: formattedData,
    });
  } catch (error) {
    logger.error(`Error fetching Realisasi per Jenis Belanja: ${error.message}`);
    logger.error(`Error stack: ${error.stack}`);

    // Return mock data as fallback
    const mockData = {
      categories: ["51 - Pegawai", "52 - Barang", "53 - Modal", "57 - Bansos"],
      series: [
        {
          name: "Pagu DIPA",
          data: [450000000000000, 320000000000000, 280000000000000, 150000000000000],
        },
        {
          name: "Realisasi",
          data: [380000000000000, 250000000000000, 200000000000000, 120000000000000],
        },
      ],
      raw: [
        {
          jenis_belanja: "51",
          label: "51 - Pegawai",
          pagu_dipa: 450000000000000,
          realisasi: 380000000000000,
        },
        {
          jenis_belanja: "52",
          label: "52 - Barang",
          pagu_dipa: 320000000000000,
          realisasi: 250000000000000,
        },
        {
          jenis_belanja: "53",
          label: "53 - Modal",
          pagu_dipa: 280000000000000,
          realisasi: 200000000000000,
        },
        {
          jenis_belanja: "57",
          label: "57 - Bansos",
          pagu_dipa: 150000000000000,
          realisasi: 120000000000000,
        },
      ],
    };

    logger.error("Returning mock data for Realisasi per Jenis Belanja due to database error");

    res.json({
      success: true,
      data: mockData,
      warning: "Using mock data due to database connection issues",
    });
  }
};

/**
 * Get Realisasi K/L dengan Pagu Program Terbesar data for bar chart
 * Returns top 5 programs with highest Pagu DIPA
 */
export const getRealisasiKLPaguProgramTerbesar = async (req, res) => {
  try {
    const { kanwil } = req.query;

    logger.info(
      `Fetching Realisasi K/L dengan Pagu Program Terbesar with kanwil filter: ${kanwil} for user ${req.user.id} (${req.user.username})`,
    );

    // Generate cache key based on kanwil filter
    const cacheKey = `realisasiKLPaguProgramTerbesar_${kanwil || "all"}`;

    // Check if data exists in cache
    const cachedData = await dashboardCache.get(cacheKey);
    if (cachedData) {
      logger.info(
        `Returning cached Realisasi K/L dengan Pagu Program Terbesar data for kanwil: ${kanwil}`,
      );
      return res.json({
        success: true,
        data: cachedData,
        cached: true,
      });
    }

    // Build WHERE clause for kanwil filtering
    let whereClause = "WHERE a.kddept <> 999";
    if (kanwil && kanwil !== "all") {
      whereClause += ` AND a.kd_kanwil = '${kanwil}'`;
    }

    // Test database connection first
    try {
      await sequelize.authenticate();
    } catch (dbError) {
      logger.error(`Database connection failed: ${dbError.message}`);
      throw new Error("Database connection failed");
    }

    // Query for K/L dengan Pagu Program Terbesar (using the provided SQL)
    const klPaguProgramTerbesarQuery = `
      SELECT
        a.kdprogram AS kode_program,
        b.nmprogram AS nama_program,
        sum(pagu_dipa) AS pagu_dipa,
        sum(real1+real2+real3+real4+real5+real6+real7+real8+real9+real10+real11+real12) AS realisasi
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025 a
      LEFT JOIN dbref.t_program_2025 b ON a.kddept=b.kddept AND a.kdunit=b.kdunit AND a.kdprogram = b.kdprogram
      ${whereClause}
      GROUP BY a.kdprogram
      ORDER BY sum(pagu_dipa) DESC
      LIMIT 5
    `;

    // Execute query
    const results = await sequelize.query(klPaguProgramTerbesarQuery, {
      type: QueryTypes.SELECT,
    });

    // Transform data for the frontend
    const programData = results.map((item) => ({
      kode_program: item.kode_program,
      nama_program: item.nama_program || `Program ${item.kode_program}`,
      pagu_dipa: parseInt(item.pagu_dipa) || 0,
      realisasi: parseInt(item.realisasi) || 0,
    }));

    logger.info(
      `K/L dengan Pagu Program Terbesar data successfully retrieved for user ${req.user.id}`,
    );

    // Cache the data for future requests
    await dashboardCache.set(cacheKey, programData, secondsUntilNextJakartaRollover(5));
    logger.info(`K/L dengan Pagu Program Terbesar data cached with key: ${cacheKey}`);

    res.json({
      success: true,
      data: programData,
    });
  } catch (error) {
    logger.error(`Error fetching K/L dengan Pagu Program Terbesar: ${error.message}`);
    logger.error(`Error stack: ${error.stack}`);

    // Return mock data as fallback
    const mockData = [
      {
        kode_program: "001",
        nama_program: "Program Pendidikan Dasar",
        pagu_dipa: 45000000000000,
        realisasi: 38000000000000,
      },
      {
        kode_program: "002",
        nama_program: "Program Kesehatan Masyarakat",
        pagu_dipa: 42000000000000,
        realisasi: 35000000000000,
      },
      {
        kode_program: "003",
        nama_program: "Program Infrastruktur Transportasi",
        pagu_dipa: 38000000000000,
        realisasi: 32000000000000,
      },
      {
        kode_program: "004",
        nama_program: "Program Bantuan Sosial",
        pagu_dipa: 35000000000000,
        realisasi: 28000000000000,
      },
      {
        kode_program: "005",
        nama_program: "Program Keamanan dan Pertahanan",
        pagu_dipa: 32000000000000,
        realisasi: 26000000000000,
      },
    ];

    logger.error("Returning mock data for K/L dengan Pagu Program Terbesar due to database error");

    res.json({
      success: true,
      data: mockData,
      warning: "Using mock data due to database connection issues",
    });
  }
};

/**
 * Get Realisasi K/L dengan Pagu DIPA Terbesar data for bar chart
 * Returns top 5 K/L (Kementerian/Lembaga) with highest Pagu DIPA
 */
/**
 * Get Tren Realisasi Bulanan Per Jenis Belanja data for line chart
 * Returns monthly realization data grouped by expense types (jenis belanja)
 */
export const getTrenRealisasiBulananPerJenisBelanja = async (req, res) => {
  try {
    const { kanwil } = req.query;

    logger.info(
      `Fetching Tren Realisasi Bulanan Per Jenis Belanja with kanwil filter: ${kanwil} for user ${req.user.id} (${req.user.username})`,
    );

    // Generate cache key based on kanwil filter
    const cacheKey = `trenRealisasiBulananPerJenisBelanja_${kanwil || "all"}`;

    // Check if data exists in cache
    const cachedData = await dashboardCache.get(cacheKey);
    if (cachedData) {
      logger.info(
        `Returning cached Tren Realisasi Bulanan Per Jenis Belanja data for kanwil: ${kanwil}`,
      );
      return res.json({
        success: true,
        data: cachedData,
        cached: true,
      });
    }

    // Build WHERE clause for kanwil filtering
    let whereClause = "WHERE a.kddept <> 999 AND LEFT(kdakun, 2) IN ('51', '52', '53', '57')";
    if (kanwil && kanwil !== "all") {
      whereClause += ` AND a.kd_kanwil = '${kanwil}'`;
    }

    // Test database connection first
    try {
      await sequelize.authenticate();
    } catch (dbError) {
      logger.error(`Database connection failed: ${dbError.message}`);
      throw new Error("Database connection failed");
    }

    // Query for Tren Realisasi Bulanan Per Jenis Belanja (using the provided SQL)
    const trenRealisasiBulananQuery = `
      SELECT
        LEFT(kdakun, 2) as jenis_belanja,
        sum(real1) AS jan,
        sum(real2) AS feb,
        sum(real3) AS mar,
        sum(real4) AS apr,
        sum(real5) AS mei,
        sum(real6) AS jun,
        sum(real7) AS jul,
        sum(real8) AS agt,
        sum(real9) AS sep,
        sum(real10) AS okt,
        sum(real11) AS nov,
        sum(real12) AS des
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025 a
      ${whereClause}
      GROUP BY LEFT(kdakun, 2)
      ORDER BY LEFT(kdakun, 2) ASC
    `;

    // Execute query
    const results = await sequelize.query(trenRealisasiBulananQuery, {
      type: QueryTypes.SELECT,
    });

    // Map jenis_belanja codes to proper labels
    const jenisBelanjaLabels = {
      51: "51 - Pegawai",
      52: "52 - Barang",
      53: "53 - Modal",
      57: "57 - Bansos",
    };

    // Transform data for line chart format
    const chartData = results.map((item) => ({
      jenis_belanja: item.jenis_belanja,
      label: jenisBelanjaLabels[item.jenis_belanja] || `Jenis ${item.jenis_belanja}`,
      jan: parseFloat(item.jan) || 0,
      feb: parseFloat(item.feb) || 0,
      mar: parseFloat(item.mar) || 0,
      apr: parseFloat(item.apr) || 0,
      mei: parseFloat(item.mei) || 0,
      jun: parseFloat(item.jun) || 0,
      jul: parseFloat(item.jul) || 0,
      agt: parseFloat(item.agt) || 0,
      sep: parseFloat(item.sep) || 0,
      okt: parseFloat(item.okt) || 0,
      nov: parseFloat(item.nov) || 0,
      des: parseFloat(item.des) || 0,
    }));

    // Format for line chart with series data
    const formattedData = {
      categories: [
        "Jan",
        "Feb",
        "Mar",
        "Apr",
        "Mei",
        "Jun",
        "Jul",
        "Agt",
        "Sep",
        "Okt",
        "Nov",
        "Des",
      ],
      series: chartData.map((item) => ({
        name: item.label,
        data: [
          item.jan,
          item.feb,
          item.mar,
          item.apr,
          item.mei,
          item.jun,
          item.jul,
          item.agt,
          item.sep,
          item.okt,
          item.nov,
          item.des,
        ],
      })),
      raw: chartData,
    };

    logger.info(
      `Tren Realisasi Bulanan Per Jenis Belanja data successfully retrieved for user ${req.user.id}`,
    );

    // Cache the data for future requests
    await dashboardCache.set(cacheKey, formattedData, secondsUntilNextJakartaRollover(5));
    logger.info(`Tren Realisasi Bulanan Per Jenis Belanja data cached with key: ${cacheKey}`);

    res.json({
      success: true,
      data: formattedData,
    });
  } catch (error) {
    logger.error(`Error fetching Tren Realisasi Bulanan Per Jenis Belanja: ${error.message}`);
    logger.error(`Error stack: ${error.stack}`);

    // Return mock data as fallback
    const mockData = {
      categories: [
        "Jan",
        "Feb",
        "Mar",
        "Apr",
        "Mei",
        "Jun",
        "Jul",
        "Agt",
        "Sep",
        "Okt",
        "Nov",
        "Des",
      ],
      series: [
        {
          name: "51 - Pegawai",
          data: [
            25000000000000, 28000000000000, 32000000000000, 35000000000000, 38000000000000,
            42000000000000, 45000000000000, 48000000000000, 52000000000000, 55000000000000,
            58000000000000, 62000000000000,
          ],
        },
        {
          name: "52 - Barang",
          data: [
            15000000000000, 18000000000000, 22000000000000, 25000000000000, 28000000000000,
            32000000000000, 35000000000000, 38000000000000, 42000000000000, 45000000000000,
            48000000000000, 52000000000000,
          ],
        },
        {
          name: "53 - Modal",
          data: [
            12000000000000, 15000000000000, 18000000000000, 22000000000000, 25000000000000,
            28000000000000, 32000000000000, 35000000000000, 38000000000000, 42000000000000,
            45000000000000, 48000000000000,
          ],
        },
        {
          name: "57 - Bansos",
          data: [
            8000000000000, 10000000000000, 12000000000000, 15000000000000, 18000000000000,
            22000000000000, 25000000000000, 28000000000000, 32000000000000, 35000000000000,
            38000000000000, 42000000000000,
          ],
        },
      ],
      raw: [
        {
          jenis_belanja: "51",
          label: "51 - Pegawai",
          jan: 25000000000000,
          feb: 28000000000000,
          mar: 32000000000000,
          apr: 35000000000000,
          mei: 38000000000000,
          jun: 42000000000000,
          jul: 45000000000000,
          agt: 48000000000000,
          sep: 52000000000000,
          okt: 55000000000000,
          nov: 58000000000000,
          des: 62000000000000,
        },
        {
          jenis_belanja: "52",
          label: "52 - Barang",
          jan: 15000000000000,
          feb: 18000000000000,
          mar: 22000000000000,
          apr: 25000000000000,
          mei: 28000000000000,
          jun: 32000000000000,
          jul: 35000000000000,
          agt: 38000000000000,
          sep: 42000000000000,
          okt: 45000000000000,
          nov: 48000000000000,
          des: 52000000000000,
        },
        {
          jenis_belanja: "53",
          label: "53 - Modal",
          jan: 12000000000000,
          feb: 15000000000000,
          mar: 18000000000000,
          apr: 22000000000000,
          mei: 25000000000000,
          jun: 28000000000000,
          jul: 32000000000000,
          agt: 35000000000000,
          sep: 38000000000000,
          okt: 42000000000000,
          nov: 45000000000000,
          des: 48000000000000,
        },
        {
          jenis_belanja: "57",
          label: "57 - Bansos",
          jan: 8000000000000,
          feb: 10000000000000,
          mar: 12000000000000,
          apr: 15000000000000,
          mei: 18000000000000,
          jun: 22000000000000,
          jul: 25000000000000,
          agt: 28000000000000,
          sep: 32000000000000,
          okt: 35000000000000,
          nov: 38000000000000,
          des: 42000000000000,
        },
      ],
    };

    logger.error(
      "Returning mock data for Tren Realisasi Bulanan Per Jenis Belanja due to database error",
    );

    res.json({
      success: true,
      data: mockData,
      warning: "Using mock data due to database connection issues",
    });
  }
};

export const getRealisasiKLPaguTerbesar = async (req, res) => {
  try {
    const { kanwil } = req.query;

    logger.info(
      `Fetching Realisasi K/L dengan Pagu DIPA Terbesar with kanwil filter: ${kanwil} for user ${req.user.id} (${req.user.username})`,
    );

    // Generate cache key based on kanwil filter
    const cacheKey = `realisasiKLPaguTerbesar_${kanwil || "all"}`;

    // Check if data exists in cache
    const cachedData = await dashboardCache.get(cacheKey);
    if (cachedData) {
      logger.info(
        `Returning cached Realisasi K/L dengan Pagu DIPA Terbesar data for kanwil: ${kanwil}`,
      );
      return res.json({
        success: true,
        data: cachedData,
        cached: true,
      });
    }

    // Build WHERE clause for kanwil filtering
    let whereClause = "WHERE a.kddept <> 999";
    if (kanwil && kanwil !== "all") {
      whereClause += ` AND a.kd_kanwil = '${kanwil}'`;
    }

    // Test database connection first
    try {
      await sequelize.authenticate();
    } catch (dbError) {
      logger.error(`Database connection failed: ${dbError.message}`);
      throw new Error("Database connection failed");
    }

    // Query for K/L dengan Pagu DIPA Terbesar (using the provided SQL)
    const klPaguTerbesarQuery = `
      SELECT
        a.kddept AS kode_kementerian,
        nmdept AS nama_kementerian,
        sum(pagu_dipa) AS pagu_dipa,
        sum(real1+real2+real3+real4+real5+real6+real7+real8+real9+real10+real11+real12) AS realisasi
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025 a
      LEFT JOIN dbref.t_dept_2025 b ON a.kddept = b.kddept
      ${whereClause}
      GROUP BY a.kddept
      ORDER BY sum(pagu_dipa) DESC
      LIMIT 5
    `;

    // Execute query
    const results = await sequelize.query(klPaguTerbesarQuery, {
      type: QueryTypes.SELECT,
    });

    // Transform data for the frontend
    const klData = results.map((item) => ({
      kode_kementerian: item.kode_kementerian,
      nama_kementerian: item.nama_kementerian || `Kementerian ${item.kode_kementerian}`,
      pagu_dipa: parseInt(item.pagu_dipa) || 0,
      realisasi: parseInt(item.realisasi) || 0,
    }));

    logger.info(
      `K/L dengan Pagu DIPA Terbesar data successfully retrieved for user ${req.user.id}`,
    );

    // Cache the data for future requests
    await dashboardCache.set(cacheKey, klData, secondsUntilNextJakartaRollover(5));
    logger.info(`K/L dengan Pagu DIPA Terbesar data cached with key: ${cacheKey}`);

    res.json({
      success: true,
      data: klData,
    });
  } catch (error) {
    logger.error(`Error fetching K/L dengan Pagu DIPA Terbesar: ${error.message}`);
    logger.error(`Error stack: ${error.stack}`);

    // Return mock data as fallback
    const mockData = [
      {
        kode_kementerian: "001",
        nama_kementerian: "Kemendikbudristek",
        pagu_dipa: 85000000000000,
        realisasi: 72000000000000,
      },
      {
        kode_kementerian: "002",
        nama_kementerian: "Kemenkes",
        pagu_dipa: 78000000000000,
        realisasi: 65000000000000,
      },
      {
        kode_kementerian: "003",
        nama_kementerian: "Kemenhub",
        pagu_dipa: 72000000000000,
        realisasi: 58000000000000,
      },
      {
        kode_kementerian: "004",
        nama_kementerian: "Kemenag",
        pagu_dipa: 68000000000000,
        realisasi: 55000000000000,
      },
      {
        kode_kementerian: "005",
        nama_kementerian: "Kemendagri",
        pagu_dipa: 65000000000000,
        realisasi: 52000000000000,
      },
    ];

    logger.error("Returning mock data for K/L dengan Pagu DIPA Terbesar due to database error");

    res.json({
      success: true,
      data: mockData,
      warning: "Using mock data due to database connection issues",
    });
  }
};

/**
 * Get Persentase Realisasi per K/L (Kementerian/Lembaga)
 * Returns percentage of realization vs pagu for each K/L
 */
export const getPersentaseRealisasiKL = async (req, res) => {
  try {
    const { kanwil } = req.query;

    logger.info(
      `Fetching Persentase Realisasi K/L with kanwil filter: ${kanwil} for user ${req.user.id} (${req.user.username})`,
    );

    // Generate cache key based on kanwil filter
    const cacheKey = `persentaseRealisasiKL_${kanwil || "all"}`;

    // Return cached data if available
    const cachedData = await dashboardCache.get(cacheKey);
    if (cachedData) {
      logger.info(`Returning cached Persentase Realisasi K/L data for kanwil: ${kanwil}`);
      return res.json({ success: true, data: cachedData, cached: true });
    }

    // WHERE clause
    let whereClause = "WHERE a.kddept <> 999 AND LEFT(a.kdakun, 2) IN ('51', '52', '53', '57')";
    const replacements = {};
    if (kanwil && kanwil !== "all") {
      whereClause += ` AND a.kd_kanwil = :kanwil`;
      replacements.kanwil = kanwil;
    }

    // DB connection
    try {
      await sequelize.authenticate();
    } catch (dbError) {
      logger.error(`Database connection failed: ${dbError.message}`);
      throw new Error("Database connection failed");
    }

    // Query
    const sql = `
      SELECT
        a.kddept AS kode_ba,
        b.nmdept AS nama_ba,
        (SUM(real1+real2+real3+real4+real5+real6+real7+real8+real9+real10+real11+real12) / SUM(pagu_dipa)) AS persentase
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025 a
      LEFT JOIN dbref.t_dept_2025 b ON a.kddept=b.kddept
      ${whereClause}
      GROUP BY a.kddept, b.nmdept
      HAVING persentase IS NOT NULL
      ORDER BY a.kddept ASC;
    `;

    const results = await sequelize.query(sql, { type: QueryTypes.SELECT, replacements });

    const data = results.map((item) => ({
      kode_ba: String(item.kode_ba),
      nama_ba: item.nama_ba || `K/L ${item.kode_ba}`,
      persentase: Math.round((parseFloat(item.persentase) * 100 + Number.EPSILON) * 100) / 100,
    }));

    await dashboardCache.set(cacheKey, data, secondsUntilNextJakartaRollover(5));

    return res.json({ success: true, data });
  } catch (error) {
    logger.error(`Error fetching Persentase Realisasi K/L: ${error.message}`);
    const mockData = [
      { kode_ba: "001", nama_ba: "Kementerian A", persentase: 72.5 },
      { kode_ba: "002", nama_ba: "Kementerian B", persentase: 65.1 },
      { kode_ba: "003", nama_ba: "Kementerian C", persentase: 80.3 },
    ];
    return res.json({
      success: true,
      data: mockData,
      warning: "Using mock data due to database error",
    });
  }
};

export const getRealisasiKLPerFungsi = async (req, res) => {
  try {
    const { kanwil } = req.query;

    logger.info(
      `Fetching Realisasi K/L per Fungsi with kanwil filter: ${kanwil} for user ${req.user.id} (${req.user.username})`,
    );

    // Cache key
    const cacheKey = `realisasiKLPerFungsi_${kanwil || "all"}`;
    const cached = await dashboardCache.get(cacheKey);
    if (cached) {
      logger.info(`Returning cached Realisasi K/L per Fungsi for kanwil: ${kanwil}`);
      return res.json({ success: true, data: cached, cached: true });
    }

    // Build WHERE with optional kanwil using replacements for safety
    let whereClause =
      "WHERE a.kddept <> 999 AND LEFT(a.kdakun, 2) IN ('51','52','53','57') AND a.kdfungsi IS NOT NULL";
    const replacements = {};
    if (kanwil && kanwil !== "all") {
      whereClause += " AND a.kd_kanwil = :kanwil";
      replacements.kanwil = kanwil;
    }

    // Test DB connection
    try {
      await sequelize.authenticate();
    } catch (dbError) {
      logger.error(`Database connection failed: ${dbError.message}`);
      throw new Error("Database connection failed");
    }

    // SQL based on user's specification
    const sql = `
      SELECT
          a.kdfungsi AS kode_fungsi,
          b.nmfungsi AS nama_fungsi,
          sum(pagu_dipa) AS pagu_dipa,
          sum(real1+real2+real3+real4+real5+real6+real7+real8+real9+real10+real11+real12) AS realisasi
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025 a
      LEFT JOIN dbref.t_fungsi_2025 b ON a.kdfungsi=b.kdfungsi
      ${whereClause}
      GROUP BY a.kdfungsi, b.nmfungsi
      ORDER BY a.kdfungsi ASC;
    `;

    const results = await sequelize.query(sql, {
      type: QueryTypes.SELECT,
      replacements,
    });

    // Transform to chart format for MultipleBarChartComponent
    const items = results.map((r) => ({
      kode_fungsi: String(r.kode_fungsi),
      nama_fungsi: r.nama_fungsi || `Fungsi ${r.kode_fungsi}`,
      pagu_dipa: parseInt(r.pagu_dipa) || 0,
      realisasi: parseInt(r.realisasi) || 0,
    }));

    const categories = items.map((it) => `${it.kode_fungsi.padStart(2, "0")} - ${it.nama_fungsi}`);
    const formatted = {
      categories,
      series: [
        { name: "Pagu DIPA", data: items.map((it) => it.pagu_dipa) },
        { name: "Realisasi", data: items.map((it) => it.realisasi) },
      ],
      raw: items,
    };

    await dashboardCache.set(cacheKey, formatted, secondsUntilNextJakartaRollover(5));

    return res.json({ success: true, data: formatted });
  } catch (error) {
    logger.error(`Error fetching Realisasi K/L per Fungsi: ${error.message}`);

    // Fallback mock data
    const mock = {
      categories: [
        "01 - Pendidikan",
        "02 - Kesehatan",
        "03 - Infrastruktur",
        "04 - Pertahanan",
        "05 - Sosial",
      ],
      series: [
        {
          name: "Pagu DIPA",
          data: [60000000000000, 50000000000000, 45000000000000, 30000000000000, 28000000000000],
        },
        {
          name: "Realisasi",
          data: [52000000000000, 43000000000000, 38000000000000, 26000000000000, 24000000000000],
        },
      ],
      raw: [
        {
          kode_fungsi: "01",
          nama_fungsi: "Pendidikan",
          pagu_dipa: 60000000000000,
          realisasi: 52000000000000,
        },
        {
          kode_fungsi: "02",
          nama_fungsi: "Kesehatan",
          pagu_dipa: 50000000000000,
          realisasi: 43000000000000,
        },
        {
          kode_fungsi: "03",
          nama_fungsi: "Infrastruktur",
          pagu_dipa: 45000000000000,
          realisasi: 38000000000000,
        },
        {
          kode_fungsi: "04",
          nama_fungsi: "Pertahanan",
          pagu_dipa: 30000000000000,
          realisasi: 26000000000000,
        },
        {
          kode_fungsi: "05",
          nama_fungsi: "Sosial",
          pagu_dipa: 28000000000000,
          realisasi: 24000000000000,
        },
      ],
    };

    return res.json({
      success: true,
      data: mock,
      warning: "Using mock data due to database error",
    });
  }
};
