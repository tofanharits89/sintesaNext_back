import { QueryTypes } from "sequelize";
import logger from "../config/logger.js";
import sequelizeTKD25 from "../config/sequelizeTKD25.js";
import { transferCache } from "../services/redisCache.js";

/**
 * GET DAU Transaksi main table
 * Query params (all optional):
 *  - thang | tahun: year filter -> maps to A.THANG
 *  - kppn | kdkppn: KPPN code -> maps to A.KDKPPN
 *  - kabkota | kdpemda: Pemda code -> maps to A.KDPEMDA
 *  - bulan: month number (1-12) -> maps to A.BULAN
 */
export const getDauTransaksi = async (req, res) => {
  try {
    const thang = Number(req.query?.thang ?? req.query?.tahun);
    const kppn = (req.query?.kppn ?? req.query?.kdkppn ?? "").toString().trim();
    const kabkota = (req.query?.kabkota ?? req.query?.kdpemda ?? "").toString().trim();
    const bulan = req.query?.bulan !== undefined ? Number(req.query?.bulan) : undefined;

    const cacheKey = `dau_transaksi_${Number.isFinite(thang) ? thang : "all"}_${kppn || "all"}_${kabkota || "all"}_${Number.isFinite(bulan) ? bulan : "all"}`;
    const cached = await transferCache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached, cached: true });
    }

    const whereClauses = [];
    const replacements = {};

    if (Number.isFinite(thang)) {
      whereClauses.push("A.THANG = :thang");
      replacements.thang = thang;
    }
    if (kppn) {
      whereClauses.push("A.KDKPPN = :kppn");
      replacements.kppn = kppn;
    }
    if (kabkota) {
      whereClauses.push("A.KDPEMDA = :kabkota");
      replacements.kabkota = kabkota;
    }
    if (Number.isFinite(bulan)) {
      whereClauses.push("A.BULAN = :bulan");
      replacements.bulan = bulan;
    }

    const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(" AND ")}` : "";

    const sql = `
      SELECT
        A.ID,
        A.BULAN,
        A.THANG,
        A.NMBULAN,
        A.KDKPPN,
        D.NMKPPN,
        A.KDPEMDA,
        D.NMPEMDA,
        D.ALOKASI AS ALOKASI,
        SUM(B.NILAI) AS NILAI
      FROM
        tkd25.M_TRANSAKSI A
      LEFT JOIN
        tkd25.ALOKASI_BULANAN_LIST D ON A.KDKPPN = D.KDKPPN
        AND A.BULAN = D.BULAN
        AND A.KDPEMDA = D.KDPEMDA
      LEFT JOIN
        tkd25.DETAIL_KMK_DAU B ON A.KDKPPN = B.KDKPPN
        AND A.BULAN = B.BULAN
        AND A.KDPEMDA = B.KDKABKOTA
      ${whereSql}
      GROUP BY
        A.BULAN,
        A.KDKPPN,
        A.KDPEMDA
      ORDER BY
        A.BULAN,
        A.KDKPPN,
        A.KDPEMDA
    `;

    logger.info("Executing DAU Transaksi query", {
      thang: Number.isFinite(thang) ? thang : undefined,
      kppn: kppn || undefined,
      kabkota: kabkota || undefined,
      bulan: Number.isFinite(bulan) ? bulan : undefined,
    });

    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements,
    });

    await transferCache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error) {
    logger.error(`Error fetching DAU Transaksi: ${error.message}`, { stack: error.stack });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * POST Create a new DAU detail transaksi row
 * Table: tkd25.DETAIL_KMK_DAU
 * Body params (JSON):
 *  - kdkppn (string)
 *  - bulan (number 1-12)
 *  - kdkabkota (string) -> KDPEMDA code
 *  - jenis (string|number)
 *  - kriteria (string|number)
 *  - no_kmk (string) -> dasar pemotongan
 *  - kdakun (string)
 *  - nilai (number)
 *  - kdsatker (string)
 *  - kdlokasi (string)
 */
export const createDauDetailTransaksi = async (req, res) => {
  try {
    const {
      kdkppn,
      bulan,
      thang,
      kdkabkota,
      jenis,
      kriteria,
      no_kmk,
      kdakun,
      nilai,
      kdsatker,
      kdlokasi,
      nmbulan,
    } = req.body || {};

    const errors = [];
    const bulanNum = Number(bulan);
    const thangNum = Number(thang);
    if (!kdkppn || String(kdkppn).trim() === "") errors.push("kdkppn is required");
    if (!Number.isFinite(bulanNum) || bulanNum < 1 || bulanNum > 12)
      errors.push("bulan must be a number between 1 and 12");
    if (!Number.isFinite(thangNum)) errors.push("thang (year) must be a number");
    if (!kdkabkota || String(kdkabkota).trim() === "") errors.push("kdkabkota is required");
    const jenisNum = Number(jenis);
    if (!Number.isFinite(jenisNum)) errors.push("jenis must be a number");
    const kriteriaNum = Number(kriteria);
    if (!Number.isFinite(kriteriaNum)) errors.push("kriteria must be a number");
    if (!no_kmk || String(no_kmk).trim() === "") errors.push("no_kmk is required");
    if (!kdakun || String(kdakun).trim() === "") errors.push("kdakun is required");
    const nilaiNum = Number(nilai);
    if (!Number.isFinite(nilaiNum)) errors.push("nilai must be a number");
    if (kdsatker === undefined || kdsatker === null) errors.push("kdsatker is required");
    if (kdlokasi === undefined || kdlokasi === null) errors.push("kdlokasi is required");
    const nmbulanText = (nmbulan ?? "").toString().trim();
    if (!nmbulanText) errors.push("nmbulan is required");

    if (errors.length) {
      return res.status(400).json({ success: false, message: errors.join(", ") });
    }

    const sql = `
      INSERT INTO tkd25.DETAIL_KMK_DAU (
        THANG, BULAN, JENIS_KMK, KRITERIA, NO_KMK, KDKPPN, KDKABKOTA, KDAKUN, KDSATKER, KDLOKASI, NILAI, UPDATE_DATA, NMBULAN, createdAt, updatedAt
      ) VALUES (
        :thang, :bulan, :jenis_kmk, :kriteria, :no_kmk, :kdkppn, :kdkabkota, :kdakun, :kdsatker, :kdlokasi, :nilai, NOW(), :nmbulan, NOW(), NOW()
      )
    `;

    const bulanStr = String(bulanNum).padStart(2, "0");
    const nmbulanUpper = nmbulanText.toUpperCase();

    logger.info("Inserting DAU detail transaksi", {
      thang: thangNum,
      bulan: bulanStr,
      jenis_kmk: jenisNum,
      kriteria: kriteriaNum,
      no_kmk: String(no_kmk).trim(),
      kdkppn: String(kdkppn).trim(),
      kdkabkota: String(kdkabkota).trim(),
      kdakun: String(kdakun).trim(),
      nilai: nilaiNum,
      kdsatker: String(kdsatker ?? "").trim(),
      kdlokasi: String(kdlokasi ?? "").trim(),
      nmbulan: nmbulanUpper,
    });

    await sequelizeTKD25.query(sql, {
      type: QueryTypes.INSERT,
      replacements: {
        thang: thangNum,
        bulan: bulanStr,
        jenis_kmk: jenisNum,
        kriteria: kriteriaNum,
        no_kmk: String(no_kmk).trim(),
        kdkppn: String(kdkppn).trim(),
        kdkabkota: String(kdkabkota).trim(),
        kdakun: String(kdakun).trim(),
        kdsatker: String(kdsatker ?? "").trim(),
        kdlokasi: String(kdlokasi ?? "").trim(),
        nilai: nilaiNum,
        nmbulan: nmbulanUpper,
      },
    });

    // Invalidate DAU transaksi caches
    try {
      const keys = await transferCache.keys();
      const dauKeys = keys.filter((k) => k.startsWith("dau_transaksi_"));
      for (const key of dauKeys) {
        await transferCache.del(key);
      }
    } catch {}

    return res.status(201).json({ success: true, message: "Detail transaksi created" });
  } catch (error) {
    logger.error(`Error creating DAU detail transaksi: ${error.message}`, { stack: error.stack });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * GET Rekap penyaluran DAU per bulan untuk 1 pemda
 * Query params: kdpemda (required), bulan (required: 1-12)
 * SQL source: tkd25.rekap
 */
export const getDauRekapBulanan = async (req, res) => {
  try {
    const kdpemda = (req.query?.kdpemda || "").toString().trim();
    const bulan = Number(req.query?.bulan);

    if (!kdpemda || !Number.isFinite(bulan)) {
      return res.status(400).json({ success: false, message: "kdpemda and bulan are required" });
    }

    const cacheKey = `dau_rekap_bulanan_${kdpemda}_${bulan}`;
    const cached = await transferCache.get(cacheKey);
    if (cached) return res.json({ success: true, data: cached, cached: true });

    const sql = `
      SELECT thang,
             kdpemda,
             nmpemda,
             pagu,
             alokasi_bulan,
             UPPER(nmbulan) AS nmbulan,
             bulan,
             tunda,
             cabut,
             potongan,
             salur
      FROM tkd25.rekap
      WHERE kdpemda = :kdpemda AND bulan = :bulan
    `;

    logger.info("Executing DAU Rekap Bulanan query", { kdpemda, bulan });

    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { kdpemda, bulan },
    });

    await transferCache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error) {
    logger.error(`Error fetching DAU Rekap Bulanan: ${error.message}`, { stack: error.stack });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * GET Penundaan dan Pencabutan DAU by pemda
 * Query params: kdpemda (required)
 */
export const getDauPenundaanCabutByPemda = async (req, res) => {
  try {
    const kdpemda = (req.query?.kdpemda || "").toString().trim();
    if (!kdpemda) {
      return res.status(400).json({ success: false, message: "kdpemda is required" });
    }

    const cacheKey = `dau_penundaan_cabut_${kdpemda}`;
    const cached = await transferCache.get(cacheKey);
    if (cached) return res.json({ success: true, data: cached, cached: true });

    const sql = `
      SELECT a.jenis,
             b.nmjenis,
             a.kriteria,
             c.nm_kriteria,
             a.no_kmk,
             d.kmk_cabut,
             a.kdkppn,
             a.kdpemda,
             a.jan,
             a.peb,
             a.mar,
             a.apr,
             a.mei,
             a.jun,
             a.jul,
             a.ags,
             a.sep,
             a.okt,
             a.nov,
             a.des,
             a.update_data,
             a.status_cabut
      FROM tkd25.ref_kmk_penundaan a
      LEFT OUTER JOIN (SELECT b.jenis, b.nmjenis FROM tkd25.ref_kmk b) b ON a.jenis = b.jenis
      LEFT OUTER JOIN (SELECT c.id, c.id_kriteria, c.nm_kriteria FROM tkd25.ref_kmk_dau_kriteria c) c ON a.jenis = c.id AND a.kriteria = c.id_kriteria
      LEFT OUTER JOIN (
        SELECT d.jenis, d.kriteria, d.kmk_cabut, d.kdkppn, d.kdpemda, d.kmk_tunda
        FROM tkd25.ref_kmk_pencabutan d
        GROUP BY d.jenis, d.kriteria, d.kdkppn, d.kdpemda, d.kmk_tunda
      ) d ON a.jenis = d.jenis AND a.kriteria = d.kriteria AND a.kdkppn = d.kdkppn AND a.kdpemda = d.kdpemda AND a.no_kmk = d.kmk_tunda
      WHERE a.kdpemda = :kdpemda
      ORDER BY a.no_kmk
    `;

    logger.info("Executing Penundaan & Pencabutan by pemda query", { kdpemda });

    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { kdpemda },
    });

    await transferCache.set(cacheKey, rows);
  } catch (error) {
    logger.error(`Error fetching Penundaan & Pencabutan DAU: ${error.message}`, {
      stack: error.stack,
    });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * GET Rekapitulasi penyaluran DAU (semua bulan) untuk 1 pemda
 * Query params: kdpemda (required)
 */
export const getDauRekapByPemda = async (req, res) => {
  try {
    const kdpemda = (req.query?.kdpemda || "").toString().trim();
    if (!kdpemda) {
      return res.status(400).json({ success: false, message: "kdpemda is required" });
    }

    const cacheKey = `dau_rekap_${kdpemda}`;
    const cached = await transferCache.get(cacheKey);
    if (cached) return res.json({ success: true, data: cached, cached: true });

    const sql = `
      SELECT thang,
             bulan,
             kdkppn,
             nmkppn,
             kdpemda,
             nmpemda,
             nmbulan,
             pagu,
             alokasi_bulan,
             tunda,
             cabut,
             potongan,
             salur,
             kdkanwil
      FROM tkd25.rekap
      WHERE kdpemda = :kdpemda
      ORDER BY thang, bulan
    `;

    logger.info("Executing DAU Rekap by pemda query", { kdpemda });

    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { kdpemda },
    });

    await transferCache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error) {
    logger.error(`Error fetching DAU Rekap by pemda: ${error.message}`, { stack: error.stack });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * GET KMK DAU main table
 * Optional query params:
 *  - year: filter by a.thang
 */
// =====================
// Reference Endpoints (DAU Rekam Data Transaksi modal)
// =====================

/**
 * GET Jenis KMK options
 * Source: tkd25.ref_kmk
 */
export const getRefJenisOptions = async (req, res) => {
  try {
    const cacheKey = "ref_jenis_options";
    const cached = await transferCache.get(cacheKey);
    if (cached) return res.json({ success: true, data: cached, cached: true });

    const sql = `
      SELECT jenis, nmjenis
      FROM tkd25.ref_kmk
      ORDER BY jenis
    `;
    const rows = await sequelizeTKD25.query(sql, { type: QueryTypes.SELECT });
    await transferCache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error) {
    logger.error(`Error fetching ref jenis options: ${error.message}`, { stack: error.stack });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * GET Kriteria options by Jenis (hierarchical)
 * Query: jenis (required)
 * Source: tkd25.ref_kmk_dau_kriteria
 */
export const getRefKriteriaByJenis = async (req, res) => {
  try {
    const jenis = (req.query?.jenis || "").toString().trim();
    if (!jenis) return res.status(400).json({ success: false, message: "jenis is required" });

    const cacheKey = `ref_kriteria_${jenis}`;
    const cached = await transferCache.get(cacheKey);
    if (cached) return res.json({ success: true, data: cached, cached: true });

    const sql = `
      SELECT id, id_kriteria, nm_kriteria
      FROM tkd25.ref_kmk_dau_kriteria
      WHERE id = :jenis
      ORDER BY id_kriteria
    `;
    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { jenis },
    });
    await transferCache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error) {
    logger.error(`Error fetching ref kriteria by jenis: ${error.message}`, { stack: error.stack });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * GET Dasar KMK Pemotongan by Kriteria
 * Query: kriteria (required)
 * Source: tkd25.ref_kmk_dau
 */
export const getRefDasarPemotonganByKriteria = async (req, res) => {
  try {
    const kriteria = (req.query?.kriteria || "").toString().trim();
    if (!kriteria) return res.status(400).json({ success: false, message: "kriteria is required" });

    const cacheKey = `ref_dasar_pemotongan_${kriteria}`;
    const cached = await transferCache.get(cacheKey);
    if (cached) return res.json({ success: true, data: cached, cached: true });

    const sql = `
      SELECT jenis, kriteria, no_kmk
      FROM tkd25.ref_kmk_dau
      WHERE kriteria = :kriteria
      GROUP BY no_kmk
      ORDER BY no_kmk DESC
    `;
    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { kriteria },
    });
    await transferCache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error) {
    logger.error(`Error fetching dasar pemotongan by kriteria: ${error.message}`, {
      stack: error.stack,
    });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * GET Kode Akun options
 * Query: kriteria (required)
 * Source: tkd25.ref_detail_potongan
 */
export const getRefKodeAkunOptions = async (req, res) => {
  try {
    const kriteria = (req.query?.kriteria || "").toString().trim();
    if (!kriteria) {
      return res.status(400).json({ success: false, message: "kriteria is required" });
    }

    const cacheKey = `ref_kode_akun_${kriteria}`;
    const cached = await transferCache.get(cacheKey);
    if (cached) return res.json({ success: true, data: cached, cached: true });

    const sql = `
      SELECT jenis_pmk, kriteria, kdakun AS akun, kdsatker, nmakun
      FROM tkd25.ref_detail_potongan
      WHERE kriteria = :kriteria
      ORDER BY kdakun
    `;
    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { kriteria },
    });
    await transferCache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error) {
    logger.error(`Error fetching kode akun options: ${error.message}`, { stack: error.stack });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

export const getKmkDauList = async (req, res) => {
  try {
    const { year } = req.query;

    const cacheKey = `kmk_dau_list_${year || "all"}`;
    const cached = await transferCache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached, cached: true });
    }

    const baseSql = `
      SELECT a.id,
             a.thang,
             a.no_kmk,
             a.tgl_kmk,
             MONTH(a.tgl_kmk) bulan,
             a.uraian,
             a.filekmk,
             a.no_kmkcabut,
             a.tglcabut,
             a.jenis,
             nmjenis,
             a.kriteria,
             nm_kriteria,
             a.status_cabut
      FROM tkd25.ref_kmk_dau a
      LEFT OUTER JOIN (
        SELECT b.jenis, b.nmjenis AS nmjenis
        FROM tkd25.ref_kmk b
      ) b ON a.jenis = b.jenis
      LEFT OUTER JOIN (
        SELECT c.id, c.id_kriteria, c.nm_kriteria AS nm_kriteria
        FROM tkd25.ref_kmk_dau_kriteria c) c ON a.jenis = c.id
        AND a.kriteria = c.id_kriteria
      ${year ? "WHERE a.thang = :year" : ""}
      GROUP BY a.no_kmk
      ORDER BY a.createdAt DESC
    `;

    logger.info("Executing KMK DAU list query", { year });

    const rows = await sequelizeTKD25.query(baseSql, {
      type: QueryTypes.SELECT,
      replacements: year ? { year } : undefined,
    });

    await transferCache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error) {
    logger.error(`Error fetching KMK DAU list: ${error.message}`, {
      stack: error.stack,
    });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * GET Data Pencabutan by no_kmk (for Jenis=2 Penundaan rows)
 * Query params:
 *  - no_kmk | nokmk | noKmk: KMK number (required)
 * Source: tkd25.ref_kmk_dau joined with tkd25.ref_kmk, tkd25.ref_kmk_dau_kriteria, tkd25.alokasi_bulanan
 */
export const getKmkPencabutanByNoKmk = async (req, res) => {
  try {
    const rawNoKmk = (
      req.query?.no_kmk ??
      req.query?.nokmk ??
      req.query?.noKmk ??
      req.query?.nomorKmk ??
      ""
    ).toString();
    const no_kmk = rawNoKmk.trim();
    if (!no_kmk) {
      return res.status(400).json({ success: false, message: "no_kmk is required" });
    }

    const cacheKey = `kmk_pencabutan_data_${no_kmk}`;
    const cached = await transferCache.get(cacheKey);
    if (cached) return res.json({ success: true, data: cached, cached: true });

    // Adapted from user-provided SQL, using tkd25 schema
    const sql = `
      SELECT 
        a.no_kmk,
        a.tgl_kmk,
        a.no_kmkcabut,
        a.tglcabut,
        c.nm_kriteria AS nm_kriteria,
        b.nmjenis AS nmjenis,
        a.kdkppn,
        a.kdpemda,
        d.nmkppn,
        d.nmpemda
      FROM tkd25.ref_kmk_dau a
      LEFT OUTER JOIN (
        SELECT b.jenis, b.nmjenis FROM tkd25.ref_kmk b
      ) b ON a.jenis = b.jenis
      LEFT OUTER JOIN (
        SELECT c.id_kriteria, c.nm_kriteria FROM tkd25.ref_kmk_dau_kriteria c
      ) c ON a.kriteria = c.id_kriteria
      LEFT OUTER JOIN (
        SELECT d.kdkppn, d.kdpemda, d.nmkppn, d.nmpemda FROM tkd25.alokasi_bulanan d
      ) d ON a.kdkppn = d.kdkppn AND a.kdpemda = d.kdpemda
      WHERE a.kdkppn IS NOT NULL AND TRIM(a.no_kmk) = :no_kmk
      GROUP BY a.no_kmk, a.kdkppn, a.kdpemda
      ORDER BY a.id DESC
    `;

    logger.info("Executing KMK Pencabutan data query", { no_kmk });

    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { no_kmk },
    });

    await transferCache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error) {
    logger.error(`Error fetching KMK Pencabutan data: ${error.message}`, {
      stack: error.stack,
    });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * GET KPPN options by no_kmk (for jenis=3 when selecting dasar penundaan)
 * Query: no_kmk (required)
 * Source: tkd25.ref_kmk_penundaan join tkd25.alokasi_bulanan
 * Returns: kdkppn, nmkppn, no_kmk
 */
export const getKppnByNoKmk = async (req, res) => {
  try {
    const rawNoKmk = (req.query?.no_kmk || "").toString();
    const no_kmk = rawNoKmk.trim();
    if (!no_kmk) {
      return res.status(400).json({ success: false, message: "no_kmk is required" });
    }

    const cacheKey = `kmk_kppn_by_${no_kmk}`;
    const cached = await transferCache.get(cacheKey);
    if (cached) return res.json({ success: true, data: cached, cached: true });

    const sql = `
      SELECT DISTINCT a.kdkppn AS kdkppn, c.nmkppn AS nmkppn, TRIM(a.no_kmk) AS no_kmk
      FROM tkd25.ref_kmk_penundaan a
      INNER JOIN tkd25.alokasi_bulanan c ON a.kdkppn = c.kdkppn
      WHERE TRIM(a.no_kmk) = :no_kmk
      ORDER BY a.kdkppn
    `;

    logger.info("Executing KPPN by no_kmk query", { no_kmk });

    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { no_kmk },
    });

    await transferCache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error) {
    logger.error(`Error fetching KPPN by no_kmk: ${error.message}`, { stack: error.stack, no_kmk });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * GET Kab/Kota options by no_kmk (and optional kppn)
 * Query: no_kmk (required), kppn (optional)
 * Source: tkd25.ref_kmk_penundaan join tkd25.m_dau_25
 * Returns: kdkabkota (kdpemda), nmkabkota (nmpemda)
 */
export const getKabKotaByNoKmk = async (req, res) => {
  try {
    const kppn = (req.query?.kppn || "").toString().trim();

    const cacheKey = `kmk_kabkota_by_${kppn || "all"}`;
    const cached = await transferCache.get(cacheKey);
    if (cached) return res.json({ success: true, data: cached, cached: true });

    const sql = `
      SELECT DISTINCT a.kdpemda AS kdkabkota, b.nmpemda AS nmkabkota
      FROM tkd25.ref_kmk_penundaan a
      LEFT JOIN tkd25.m_dau_25 b ON a.kdkppn = b.kdkppn AND a.kdpemda = b.kdpemda
      ${kppn ? "WHERE a.kdkppn = :kppn" : ""}
      ORDER BY a.kdpemda
    `;

    logger.info("Executing Kab/Kota by KPPN query", { kppn: kppn || undefined });

    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements: kppn ? { kppn } : {},
    });

    await transferCache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error) {
    logger.error(`Error fetching Kab/Kota by KPPN: ${error.message}`, {
      stack: error.stack,
      kppn: kppn || undefined,
    });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * GET Distinct Dasar Pencabutan options (for jenis=3 modal)
 * Source: tkd25.ref_kmk_cabut
 * Returns: kmktunda, no_kmkcabut, tglcabut, uraiancabut, thangcabut
 */
export const getDasarPencabutanOptions = async (req, res) => {
  try {
    const cacheKey = "kmk_dasar_pencabutan_options";
    const cached = await transferCache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached, cached: true });
    }

    logger.info("Executing Dasar Pencabutan options query (attempt no_kmk column)");
    let rows;
    try {
      const sqlNoKmk = `
        SELECT
          a.no_kmk AS kmktunda,
          a.no_kmkcabut,
          a.tglcabut,
          a.uraiancabut,
          a.thangcabut
        FROM tkd25.ref_kmk_cabut a
        WHERE a.no_kmkcabut IS NOT NULL AND TRIM(a.no_kmkcabut) <> ''
        ORDER BY a.id DESC
      `;
      rows = await sequelizeTKD25.query(sqlNoKmk, { type: QueryTypes.SELECT });
    } catch (err1) {
      logger.warn("Dasar Pencabutan query failed with no_kmk column, retrying kmktunda", {
        error: err1?.message,
      });
      const sqlKmktunda = `
        SELECT
          a.kmktunda AS kmktunda,
          a.no_kmkcabut,
          a.tglcabut,
          a.uraiancabut,
          a.thangcabut
        FROM tkd25.ref_kmk_cabut a
        WHERE a.no_kmkcabut IS NOT NULL AND TRIM(a.no_kmkcabut) <> ''
        ORDER BY a.id DESC
      `;
      rows = await sequelizeTKD25.query(sqlKmktunda, { type: QueryTypes.SELECT });
    }

    await transferCache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error) {
    logger.error(`Error fetching Dasar Pencabutan options: ${error.message}`, {
      stack: error.stack,
    });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * POST Create a new KMK Pencabutan (Penundaan) row
 * Body params (JSON):
 *  - kmktunda (string) -> Dasar Penundaan (no_kmk penundaan)
 *  - thangcabut (string|number) -> Tahun pencabutan
 *  - no_kmkcabut (string) -> Nomor KMK pencabutan
 *  - tglcabut (string: YYYY-MM-DD) -> Tanggal KMK pencabutan
 *  - uraiancabut (string) -> Uraian KMK pencabutan
 */
export const createKmkCabut = async (req, res) => {
  try {
    const { kmktunda, no_kmk, thangcabut, no_kmkcabut, tglcabut, uraiancabut } = req.body || {};
    const dasarPenundaan = (kmktunda ?? no_kmk ?? "").toString().trim();

    const errors = [];
    if (!dasarPenundaan) errors.push("kmktunda (or no_kmk) is required");
    const thangNum = Number(thangcabut);
    if (!Number.isFinite(thangNum)) errors.push("thangcabut (year) must be a number");
    if (!no_kmkcabut || String(no_kmkcabut).trim() === "") errors.push("no_kmkcabut is required");
    if (!tglcabut || String(tglcabut).trim() === "") errors.push("tglcabut is required (YYYY-MM-DD)");

    if (errors.length) {
      return res.status(400).json({ success: false, message: errors.join(", ") });
    }

    // Insert into tkd25.ref_kmk_cabut as requested
    const sqlInsertRefKmkCabut = `
      INSERT INTO tkd25.ref_kmk_cabut (
        kmktunda, thangcabut, no_kmkcabut, tglcabut, uraiancabut, createdAt, updatedAt
      ) VALUES (
        :kmktunda, :thangcabut, :no_kmkcabut, :tglcabut, :uraiancabut, NOW(), NOW()
      )
    `;

    logger.info("Inserting KMK Pencabutan into ref_kmk_cabut", {
      kmktunda: dasarPenundaan,
      thangcabut: thangNum,
      no_kmkcabut: String(no_kmkcabut).trim(),
      tglcabut: String(tglcabut).trim(),
      uraiancabut: uraiancabut ? String(uraiancabut) : null,
    });

    await sequelizeTKD25.query(sqlInsertRefKmkCabut, {
      type: QueryTypes.INSERT,
      replacements: {
        kmktunda: dasarPenundaan,
        thangcabut: thangNum,
        no_kmkcabut: String(no_kmkcabut).trim(),
        tglcabut: String(tglcabut).trim(),
        uraiancabut: uraiancabut ? String(uraiancabut) : null,
      },
    });

    // Invalidate related caches
    try {
      await transferCache.del("kmk_penundaan_list");
      await transferCache.del("kmk_dasar_pencabutan_options");
      const keys = await transferCache.keys();
      const dauKeys = keys.filter((k) => k.startsWith("kmk_dau_list_"));
      for (const key of dauKeys) {
        await transferCache.del(key);
      }
    } catch {}

    return res.status(201).json({ success: true, message: "KMK pencabutan created" });
  } catch (error) {
    logger.error(`Error creating KMK pencabutan: ${error.message}`, {
      stack: error.stack,
    });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * DELETE a KMK DAU row by id
 * Params:
 *  - id: primary key of tkd25.ref_kmk_dau
 */
export const deleteKmkDau = async (req, res) => {
  try {
    const { id } = req.params || {};
    const idNum = Number(id);
    if (!Number.isFinite(idNum)) {
      return res.status(400).json({ success: false, message: "Invalid id" });
    }

    const sql = `DELETE FROM tkd25.ref_kmk_dau WHERE id = :id LIMIT 1`;
    const result = await sequelizeTKD25.query(sql, {
      type: QueryTypes.DELETE,
      replacements: { id: idNum },
    });

    // Invalidate list caches
    try {
      const keys = await transferCache.keys();
      const dauKeys = keys.filter((k) => k.startsWith("kmk_dau_list_"));
      for (const key of dauKeys) {
        await transferCache.del(key);
      }
    } catch {}

    return res.json({ success: true, message: "KMK DAU deleted" });
  } catch (error) {
    logger.error(`Error deleting KMK DAU: ${error.message}`, { stack: error.stack });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * DELETE a KMK Penundaan row by id
 * Table: tkd25.ref_kmk_penundaan
 * Params:
 *  - id: primary key
 */
export const deleteKmkPenundaan = async (req, res) => {
  try {
    const { id } = req.params || {};
    const idNum = Number(id);
    if (!Number.isFinite(idNum)) {
      return res.status(400).json({ success: false, message: "Invalid id" });
    }

    const sql = `DELETE FROM tkd25.ref_kmk_penundaan WHERE id = :id LIMIT 1`;
    await sequelizeTKD25.query(sql, {
      type: QueryTypes.DELETE,
      replacements: { id: idNum },
    });

    // Invalidate related caches
    try {
      await transferCache.del("kmk_penundaan_list");
      const keys = await transferCache.keys();
      const related = keys.filter(
        (k) => k.startsWith("kmk_potongan_") || k.startsWith("dau_penundaan_cabut_")
      );
      for (const k of related) await transferCache.del(k);
    } catch {}

    return res.json({ success: true, message: "KMK Penundaan deleted" });
  } catch (error) {
    logger.error(`Error deleting KMK Penundaan: ${error.message}`, { stack: error.stack });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * POST Create a new KMK DAU row
 * Body params (JSON):
 *  - jenis (string|number)
 *  - kriteria (string|number)
 *  - thang (string|number)
 *  - tgl_kmk (string: YYYY-MM-DD)
 *  - no_kmk (string)
 *  - uraian (string)
 *  - filekmk (string: directory/file path)
 */
export const createKmkDau = async (req, res) => {
  try {
    const { jenis, kriteria, thang, tgl_kmk, no_kmk, uraian, filekmk } = req.body || {};

    // Basic validation
    const errors = [];
    if (jenis === undefined || jenis === null || String(jenis).trim() === "")
      errors.push("jenis is required");
    if (kriteria === undefined || kriteria === null || String(kriteria).trim() === "")
      errors.push("kriteria is required");
    const thangNum = Number(thang);
    if (!Number.isFinite(thangNum)) errors.push("thang (year) must be a number");
    if (!tgl_kmk || String(tgl_kmk).trim() === "") errors.push("tgl_kmk is required (YYYY-MM-DD)");
    if (!no_kmk || String(no_kmk).trim() === "") errors.push("no_kmk is required");

    if (errors.length) {
      return res.status(400).json({ success: false, message: errors.join(", ") });
    }

    // Determine stored file path (public URL path for downloading later)
    // If uploaded via multer, prefer that; otherwise fall back to body.filekmk
    const uploaded = req.file;
    const storedFilePath = uploaded
      ? `/transfer-daerah/dau/kmk/file/${uploaded.filename}`
      : filekmk
        ? String(filekmk)
        : null;

    // Enhanced logging for debugging file uploads
    logger.info("Creating KMK DAU with file upload details", {
      no_kmk,
      thang: thangNum,
      jenis: String(jenis),
      kriteria: String(kriteria),
      hasUploadedFile: !!uploaded,
      uploadedFilename: uploaded?.filename,
      uploadedOriginalName: uploaded?.originalname,
      uploadedSize: uploaded?.size,
      storedFilePath,
      bodyFilekmk: filekmk,
      requestHeaders: req.headers,
      requestContentType: req.headers['content-type'],
      multerFileObject: uploaded ? {
        fieldname: uploaded.fieldname,
        originalname: uploaded.originalname,
        encoding: uploaded.encoding,
        mimetype: uploaded.mimetype,
        destination: uploaded.destination,
        filename: uploaded.filename,
        path: uploaded.path,
        size: uploaded.size
      } : null,
    });

    const sql = `
      INSERT INTO tkd25.ref_kmk_dau (
        thang, no_kmk, tgl_kmk, uraian, filekmk, jenis, kriteria, createdAt, updatedAt
      ) VALUES (
        :thang, :no_kmk, :tgl_kmk, :uraian, :filekmk, :jenis, :kriteria, NOW(), NOW()
      )
    `;

    const result = await sequelizeTKD25.query(sql, {
      type: QueryTypes.INSERT,
      replacements: {
        thang: thangNum,
        no_kmk: String(no_kmk).trim(),
        tgl_kmk: String(tgl_kmk).trim(),
        uraian: uraian ? String(uraian) : null,
        filekmk: storedFilePath,
        jenis: String(jenis).trim(),
        kriteria: String(kriteria).trim(),
      },
    });

    logger.info("KMK DAU successfully inserted into database", {
      insertId: result?.[0],
      storedFilePath,
      no_kmk: String(no_kmk).trim(),
    });

    // Invalidate related caches (only the KMK DAU list ones)
    try {
      const keys = await transferCache.keys();
      const dauKeys = keys.filter((k) => k.startsWith("kmk_dau_list_"));
      for (const key of dauKeys) {
        await transferCache.del(key);
      }
    } catch (e) {
      logger.warn("Failed to invalidate cache keys for KMK DAU list", {
        error: e?.message,
      });
    }

    return res.status(201).json({ success: true, message: "KMK DAU created" });
  } catch (error) {
    logger.error(`Error creating KMK DAU: ${error.message}`, { stack: error.stack });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * GET List KMK Penundaan (Pencabutan KMK modal)
 * Uses tkd25.ref_kmk_cabut. No query params.
 */
export const getKmkPenundaanList = async (req, res) => {
  try {
    const cacheKey = "kmk_penundaan_list";
    const cached = await transferCache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached, cached: true });
    }

    const sql = `
      SELECT a.kmktunda,
             a.thangcabut,
             a.no_kmkcabut,
             a.tglcabut,
             a.uraiancabut
      FROM tkd25.ref_kmk_cabut a
      ORDER BY a.id DESC
    `;

    logger.info("Executing KMK Penundaan list query");

    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
    });

    await transferCache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error) {
    logger.error(`Error fetching KMK Penundaan list: ${error.message}`, {
      stack: error.stack,
    });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * GET Distinct Dasar Penundaan (no_kmk) options
 * Source: tkd25.tableref_kmk_penundaan
 * No query params.
 */
export const getDasarPenundaanOptions = async (req, res) => {
  try {
    const cacheKey = "kmk_dasar_penundaan_options";
    const cached = await transferCache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached, cached: true });
    }

    const sql = `
      SELECT DISTINCT
        TRIM(a.no_kmk) AS no_kmk,
        a.jenis,
        a.kriteria
      FROM tkd25.ref_kmk_dau a
      WHERE a.jenis = '2'
        AND a.no_kmk IS NOT NULL
        AND TRIM(a.no_kmk) <> ''
      ORDER BY a.createdAt DESC, a.no_kmk DESC
    `;

    logger.info("Executing Dasar Penundaan options query (from ref_kmk_dau jenis='2')");

    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
    });

    await transferCache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error) {
    logger.error(`Error fetching Dasar Penundaan options: ${error.message}`, {
      stack: error.stack,
    });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * GET Data Potongan for specific KMK and year (thang)
 * Query params:
 *  - no_kmk: KMK number (required)
 *  - thang: year (required)
 */
export const getKmkPotonganList = async (req, res) => {
  try {
    // Normalize and validate query params (support multiple aliases)
    const rawNoKmk = (
      req.query?.no_kmk ??
      req.query?.nokmk ??
      req.query?.noKmk ??
      req.query?.nomorKmk ??
      ""
    ).toString();
    const rawThang = req.query?.thang ?? req.query?.tahun;
    const no_kmk = rawNoKmk.trim();
    const thang = Number(rawThang);

    if (!no_kmk || !Number.isFinite(thang)) {
      return res.status(400).json({
        success: false,
        message: "Invalid or missing query params: no_kmk and thang",
      });
    }

    const cacheKey = `kmk_potongan_${no_kmk}_${thang}`;
    const cached = await transferCache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached, cached: true });
    }

    const sql = `
      SELECT
        a.id,
        a.thang,
        a.no_kmk,
        a.uraian,
        a.kdkppn,
        a.kdpemda,
        a.kriteria,
        a.jenis,
        (a.jan / 1000000) AS jan,
        (a.peb / 1000000) AS peb,
        (a.mar / 1000000) AS mar,
        (a.apr / 1000000) AS apr,
        (a.mei / 1000000) AS mei,
        (a.jun / 1000000) AS jun,
        (a.jul / 1000000) AS jul,
        (a.ags / 1000000) AS ags,
        (a.sep / 1000000) AS sep,
        (a.okt / 1000000) AS okt,
        (a.nov / 1000000) AS nov,
        (a.des / 1000000) AS des,
        b.nmpemda,
        b.nmkppn
      FROM
        tkd25.ref_kmk_penundaan a
      LEFT JOIN
        tkd25.m_dau_25 b
      ON
        a.kdkppn = b.kdkppn AND a.kdpemda = b.kdpemda
      WHERE a.no_kmk = :no_kmk AND a.thang = :thang
    `;

    logger.info("Executing KMK Potongan query", { no_kmk, thang });

    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { no_kmk, thang },
    });

    await transferCache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error) {
    logger.error(`Error fetching KMK Potongan: ${error.message}`, {
      stack: error.stack,
    });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * GET Data Pemotongan for specific KMK (detail level)
 * Query params:
 *  - no_kmk: KMK number (required)
 */
export const getKmkPemotonganList = async (req, res) => {
  try {
    // Normalize and validate query params (support multiple aliases)
    const rawNoKmk = (
      req.query?.no_kmk ??
      req.query?.nokmk ??
      req.query?.noKmk ??
      req.query?.nomorKmk ??
      ""
    ).toString();
    const no_kmk = rawNoKmk.trim();

    if (!no_kmk) {
      return res.status(400).json({
        success: false,
        message: "Invalid or missing query param: no_kmk",
      });
    }

    const cacheKey = `kmk_pemotongan_${no_kmk}`;
    const cached = await transferCache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached, cached: true });
    }

    const sql = `
      SELECT a.id,
             a.thang,
             a.nmbulan,
             a.no_kmk,
             a.kdkppn,
             a.bulan,
             a.kdakun,
             a.kdsatker,
             a.kdlokasi,
             a.kriteria,
             a.kdkabkota,
             a.nilai AS nilai,
             b.nmpemda,
             b.nmkppn
      FROM tkd25.detail_kmk_dau a
      LEFT JOIN tkd25.m_dau_25 b
        ON a.kdkppn = b.kdkppn AND a.kdkabkota = b.kdpemda
      WHERE a.no_kmk = :no_kmk
    `;

    logger.info("Executing KMK Pemotongan query", { no_kmk });

    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { no_kmk },
    });

    await transferCache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error) {
    logger.error(`Error fetching KMK Pemotongan: ${error.message}`, {
      stack: error.stack,
    });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};
