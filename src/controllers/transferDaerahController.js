import { QueryTypes } from "sequelize";
import logger from "../config/logger.js";
import { sequelizeTKD25 } from "../config/sequelize.js";
import NodeCache from "node-cache";

// Cache: 5 minutes TTL
const cache = new NodeCache({ stdTTL: 300, checkperiod: 60 });

/**
 * GET KMK DAU main table
 * Optional query params:
 *  - year: filter by a.thang
 */
export const getKmkDauList = async (req, res) => {
  try {
    const { year } = req.query;

    const cacheKey = `kmk_dau_list_${year || "all"}`;
    const cached = cache.get(cacheKey);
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

    cache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error) {
    logger.error(`Error fetching KMK DAU list: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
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
    const { kmktunda, thangcabut, no_kmkcabut, tglcabut, uraiancabut } =
      req.body || {};

    const errors = [];
    if (!kmktunda || String(kmktunda).trim() === "")
      errors.push("kmktunda is required");
    const thangNum = Number(thangcabut);
    if (!Number.isFinite(thangNum))
      errors.push("thangcabut (year) must be a number");
    if (!no_kmkcabut || String(no_kmkcabut).trim() === "")
      errors.push("no_kmkcabut is required");
    if (!tglcabut || String(tglcabut).trim() === "")
      errors.push("tglcabut is required (YYYY-MM-DD)");

    if (errors.length) {
      return res
        .status(400)
        .json({ success: false, message: errors.join(", ") });
    }

    const sql = `
      INSERT INTO tkd25.ref_kmk_cabut (
        kmktunda, thangcabut, no_kmkcabut, tglcabut, uraiancabut, createdAt, updatedAt
      ) VALUES (
        :kmktunda, :thangcabut, :no_kmkcabut, :tglcabut, :uraiancabut, NOW(), NOW()
      )
    `;

    logger.info("Inserting new KMK CABUT row", {
      kmktunda: String(kmktunda).trim(),
      thangcabut: thangNum,
      no_kmkcabut: String(no_kmkcabut).trim(),
    });

    await sequelizeTKD25.query(sql, {
      type: QueryTypes.INSERT,
      replacements: {
        kmktunda: String(kmktunda).trim(),
        thangcabut: thangNum,
        no_kmkcabut: String(no_kmkcabut).trim(),
        tglcabut: String(tglcabut).trim(),
        uraiancabut: uraiancabut ? String(uraiancabut) : null,
      },
    });

    // Invalidate list caches for penundaan list
    try {
      cache.del("kmk_penundaan_list");
    } catch {}

    return res
      .status(201)
      .json({ success: true, message: "KMK pencabutan created" });
  } catch (error) {
    logger.error(`Error creating KMK pencabutan: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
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
      const keys = cache.keys();
      keys
        .filter((k) => k.startsWith("kmk_dau_list_"))
        .forEach((k) => cache.del(k));
    } catch {}

    return res.json({ success: true, message: "KMK DAU deleted" });
  } catch (error) {
    logger.error(`Error deleting KMK DAU: ${error.message}`, { stack: error.stack });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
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
    const {
      jenis,
      kriteria,
      thang,
      tgl_kmk,
      no_kmk,
      uraian,
      filekmk,
    } = req.body || {};

    // Basic validation
    const errors = [];
    if (jenis === undefined || jenis === null || String(jenis).trim() === "")
      errors.push("jenis is required");
    if (
      kriteria === undefined ||
      kriteria === null ||
      String(kriteria).trim() === ""
    )
      errors.push("kriteria is required");
    const thangNum = Number(thang);
    if (!Number.isFinite(thangNum)) errors.push("thang (year) must be a number");
    if (!tgl_kmk || String(tgl_kmk).trim() === "")
      errors.push("tgl_kmk is required (YYYY-MM-DD)");
    if (!no_kmk || String(no_kmk).trim() === "")
      errors.push("no_kmk is required");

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

    const sql = `
      INSERT INTO tkd25.ref_kmk_dau (
        thang, no_kmk, tgl_kmk, uraian, filekmk, jenis, kriteria, createdAt, updatedAt
      ) VALUES (
        :thang, :no_kmk, :tgl_kmk, :uraian, :filekmk, :jenis, :kriteria, NOW(), NOW()
      )
    `;

    logger.info("Inserting new KMK DAU row", {
      no_kmk,
      thang: thangNum,
      jenis: String(jenis),
      kriteria: String(kriteria),
    });

    await sequelizeTKD25.query(sql, {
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

    // Invalidate related caches (only the KMK DAU list ones)
    try {
      const keys = cache.keys();
      keys
        .filter((k) => k.startsWith("kmk_dau_list_"))
        .forEach((k) => cache.del(k));
    } catch (e) {
      logger.warn("Failed to invalidate cache keys for KMK DAU list", {
        error: e?.message,
      });
    }

    return res.status(201).json({ success: true, message: "KMK DAU created" });
  } catch (error) {
    logger.error(`Error creating KMK DAU: ${error.message}`, { stack: error.stack });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * GET List KMK Penundaan (Pencabutan KMK modal)
 * Uses tkd25.ref_kmk_cabut. No query params.
 */
export const getKmkPenundaanList = async (req, res) => {
  try {
    const cacheKey = "kmk_penundaan_list";
    const cached = cache.get(cacheKey);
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

    cache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error) {
    logger.error(`Error fetching KMK Penundaan list: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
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
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached, cached: true });
    }

    const sql = `
      SELECT DISTINCT TRIM(a.no_kmk) AS no_kmk
      FROM tkd25.ref_kmk_penundaan a
      WHERE a.no_kmk IS NOT NULL AND TRIM(a.no_kmk) <> ''
      ORDER BY a.no_kmk DESC
    `;

    logger.info("Executing Dasar Penundaan options query");

    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
    });

    cache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error) {
    logger.error(`Error fetching Dasar Penundaan options: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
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
    const cached = cache.get(cacheKey);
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

    cache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error) {
    logger.error(`Error fetching KMK Potongan: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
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
    const cached = cache.get(cacheKey);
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

    cache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error) {
    logger.error(`Error fetching KMK Pemotongan: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};
