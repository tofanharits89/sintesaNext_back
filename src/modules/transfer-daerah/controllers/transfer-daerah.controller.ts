import { Request, Response, NextFunction } from "express";
import { QueryTypes } from "sequelize";
import logger from '../../../config/logger.js';
import sequelizeTKD25 from '../../../config/sequelizeTKD25.js';
import NodeCache from "node-cache";

// Initialize cache with 5 minute default TTL
const cache = new NodeCache({ stdTTL: 300 });

// Type definitions
interface DauTransaksiQuery {
  thang?: string;
  kdkppn?: string;
  kdpemda?: string;
  page?: string;
  limit?: string;
}

interface DauDetailTransaksiBody {
  thang: string;
  kdkppn: string;
  kdpemda: string;
  jan?: number;
  peb?: number;
  mar?: number;
  apr?: number;
  mei?: number;
  jun?: number;
  jul?: number;
  ags?: number;
  sep?: number;
  okt?: number;
  nov?: number;
  des?: number;
}

interface KmkBody {
  no_kmk: string;
  thang: string;
  kdkppn?: string;
  kdpemda?: string;
  jan?: number;
  peb?: number;
  mar?: number;
  apr?: number;
  mei?: number;
  jun?: number;
  jul?: number;
  ags?: number;
  sep?: number;
  okt?: number;
  nov?: number;
  des?: number;
}

/**
 * Get DAU Transaksi with pagination and filtering
 */
export const getDauTransaksi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    // Original JS behavior: optional filters over M_TRANSAKSI joined to ALOKASI_BULANAN_LIST and DETAIL_KMK_DAU
    const thang = Number((req.query as any)?.thang ?? (req.query as any)?.tahun);
    const kppn = ((req.query as any)?.kppn ?? (req.query as any)?.kdkppn ?? "").toString().trim();
    const kabkota = ((req.query as any)?.kabkota ?? (req.query as any)?.kdpemda ?? "").toString().trim();
    const bulan = (req.query as any)?.bulan !== undefined ? Number((req.query as any)?.bulan) : undefined;

    const cacheKey = `dau_transaksi_${Number.isFinite(thang) ? thang : 'all'}_${kppn || 'all'}_${kabkota || 'all'}_${Number.isFinite(bulan) ? bulan : 'all'}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached });
    }

    const whereClauses: string[] = [];
    const replacements: Record<string, any> = {};
    if (Number.isFinite(thang)) { whereClauses.push("A.THANG = :thang"); replacements.thang = thang; }
    if (kppn) { whereClauses.push("A.KDKPPN = :kppn"); replacements.kppn = kppn; }
    if (kabkota) { whereClauses.push("A.KDPEMDA = :kabkota"); replacements.kabkota = kabkota; }
    if (Number.isFinite(bulan)) { whereClauses.push("A.BULAN = :bulan"); replacements.bulan = bulan; }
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
      FROM tkd25.M_TRANSAKSI A
      LEFT JOIN tkd25.ALOKASI_BULANAN_LIST D ON A.KDKPPN = D.KDKPPN AND A.BULAN = D.BULAN AND A.KDPEMDA = D.KDPEMDA
      LEFT JOIN tkd25.DETAIL_KMK_DAU B ON A.KDKPPN = B.KDKPPN AND A.BULAN = B.BULAN AND A.KDPEMDA = B.KDKABKOTA
      ${whereSql}
      GROUP BY A.BULAN, A.KDKPPN, A.KDPEMDA
      ORDER BY A.BULAN, A.KDKPPN, A.KDPEMDA
    `;

    logger.info("Executing DAU Transaksi query", { thang: Number.isFinite(thang) ? thang : undefined, kppn: kppn || undefined, kabkota: kabkota || undefined, bulan: Number.isFinite(bulan) ? bulan : undefined });

    const rows = await sequelizeTKD25.query(sql, { type: QueryTypes.SELECT, replacements });
    cache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching DAU Transaksi: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Create DAU Detail Transaksi
 */
export const createDauDetailTransaksi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const data = req.body as DauDetailTransaksiBody;

    if (!data.thang || !data.kdkppn || !data.kdpemda) {
      return res.status(400).json({
        success: false,
        message: "thang, kdkppn, and kdpemda are required",
      });
    }

    const sql = `
      INSERT INTO tkd25.dau_detail_transaksi 
      (thang, kdkppn, kdpemda, jan, peb, mar, apr, mei, jun, jul, ags, sep, okt, nov, des, created_at)
      VALUES 
      (:thang, :kdkppn, :kdpemda, :jan, :peb, :mar, :apr, :mei, :jun, :jul, :ags, :sep, :okt, :nov, :des, NOW())
      ON DUPLICATE KEY UPDATE
      jan = VALUES(jan), peb = VALUES(peb), mar = VALUES(mar), apr = VALUES(apr),
      mei = VALUES(mei), jun = VALUES(jun), jul = VALUES(jul), ags = VALUES(ags),
      sep = VALUES(sep), okt = VALUES(okt), nov = VALUES(nov), des = VALUES(des),
      updated_at = NOW()
    `;

    const replacements = {
      thang: data.thang,
      kdkppn: data.kdkppn,
      kdpemda: data.kdpemda,
      jan: (data.jan || 0) * 1000000,
      peb: (data.peb || 0) * 1000000,
      mar: (data.mar || 0) * 1000000,
      apr: (data.apr || 0) * 1000000,
      mei: (data.mei || 0) * 1000000,
      jun: (data.jun || 0) * 1000000,
      jul: (data.jul || 0) * 1000000,
      ags: (data.ags || 0) * 1000000,
      sep: (data.sep || 0) * 1000000,
      okt: (data.okt || 0) * 1000000,
      nov: (data.nov || 0) * 1000000,
      des: (data.des || 0) * 1000000,
    };

    logger.info("Creating DAU Detail Transaksi", replacements);

    await sequelizeTKD25.query(sql, {
      type: QueryTypes.INSERT,
      replacements,
    });

    // Clear related cache
    cache.flushAll();

    return res.status(201).json({
      success: true,
      message: "DAU Detail Transaksi created successfully",
    });
  } catch (error: any) {
    logger.error(`Error creating DAU Detail Transaksi: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get DAU Rekap Bulanan
 */
export const getDauRekapBulanan = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    // Frontend calls with kdpemda and bulan (see hooks), match JS controller behavior
    const { kdpemda, bulan } = req.query as { kdpemda?: string; bulan?: string };

    if (!kdpemda || !bulan) {
      return res.status(400).json({ success: false, message: "kdpemda and bulan are required" });
    }

    const cacheKey = `dau_rekap_bulanan_${kdpemda}_${bulan}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached });
    }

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
      WHERE CAST(kdpemda AS UNSIGNED) = CAST(:kdpemda AS UNSIGNED)
        AND CAST(bulan AS UNSIGNED) = CAST(:bulan AS UNSIGNED)
    `;

    logger.info("Executing DAU Rekap Bulanan query", { kdpemda, bulan });

    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { kdpemda, bulan },
    });

    cache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching DAU Rekap Bulanan: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get DAU Rekap by Pemda
 */
export const getDauRekapByPemda = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { kdpemda } = req.query as { kdpemda?: string };
    if (!kdpemda) {
      return res.status(400).json({ success: false, message: "kdpemda is required" });
    }

    const cacheKey = `dau_rekap_${kdpemda}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached });
    }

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

    cache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching DAU Rekap by Pemda: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get reference jenis options
 */
export const getRefJenisOptions = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const cacheKey = "ref_jenis_options";
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached });
    }

    const sql = `
      SELECT jenis, nmjenis
      FROM tkd25.ref_kmk
      ORDER BY jenis
    `;

    logger.info("Executing ref jenis options query (tkd25.ref_kmk)");

    const rows = await sequelizeTKD25.query(sql, { type: QueryTypes.SELECT });
    cache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching reference jenis options: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get reference kriteria by jenis
 */
export const getRefKriteriaByJenis = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    // Frontend sends ?jenis=... and expects id, id_kriteria, nm_kriteria
    const { jenis } = req.query as { jenis?: string };

    if (!jenis) {
      return res.status(400).json({
        success: false,
        message: "jenis is required",
      });
    }

    const cacheKey = `ref_kriteria_${jenis}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached });
    }

    const sql = `
      SELECT id, id_kriteria, nm_kriteria
      FROM tkd25.ref_kmk_dau_kriteria
      WHERE id = :jenis
      ORDER BY id_kriteria
    `;

    logger.info("Executing reference kriteria by jenis query", { jenis });

    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { jenis },
    });

    cache.set(cacheKey, rows, 3600); // Cache for 1 hour
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching reference kriteria by jenis: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get reference dasar pemotongan by kriteria
 */
export const getRefDasarPemotonganByKriteria = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    // Frontend sends ?kriteria=... and expects a list including no_kmk
    const { kriteria } = req.query as { kriteria?: string };

    if (!kriteria) {
      return res.status(400).json({
        success: false,
        message: "kriteria is required",
      });
    }

    const cacheKey = `ref_dasar_pemotongan_${kriteria}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached });
    }

    // Mirror JS controller: take distinct no_kmk for given kriteria
    const sql = `
      SELECT jenis, kriteria, no_kmk
      FROM tkd25.ref_kmk_dau
      WHERE kriteria = :kriteria
      GROUP BY no_kmk
      ORDER BY no_kmk DESC
    `;

    logger.info("Executing reference dasar pemotongan by kriteria query", { kriteria });

    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { kriteria },
    });

    cache.set(cacheKey, rows, 3600); // Cache for 1 hour
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching reference dasar pemotongan by kriteria: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get KMK DAU list
 */
export const getKmkDauList = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { year } = req.query as { year?: string };

    const cacheKey = `kmk_dau_list_${year || "all"}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached });
    }

    const baseSql = `
      SELECT a.id,
             a.thang,
             a.no_kmk,
             a.tgl_kmk,
             MONTH(a.tgl_kmk) AS bulan,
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
        SELECT b.jenis, b.nmjenis AS nmjenis FROM tkd25.ref_kmk b
      ) b ON a.jenis = b.jenis
      LEFT OUTER JOIN (
        SELECT c.id, c.id_kriteria, c.nm_kriteria AS nm_kriteria FROM tkd25.ref_kmk_dau_kriteria c
      ) c ON a.jenis = c.id AND a.kriteria = c.id_kriteria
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
  } catch (error: any) {
    logger.error(`Error fetching KMK DAU list: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Delete KMK DAU
 */
export const deleteKmkDau = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { no_kmk, thang } = req.body as {
      no_kmk?: string;
      thang?: string;
    };

    if (!no_kmk || !thang) {
      return res.status(400).json({
        success: false,
        message: "no_kmk and thang are required",
      });
    }

    const sql = `
      DELETE FROM tkd25.ref_kmk_dau 
      WHERE TRIM(no_kmk) = :no_kmk AND thang = :thang
    `;

    logger.info("Executing delete KMK DAU query", { no_kmk, thang });

    await sequelizeTKD25.query(sql, {
      type: QueryTypes.DELETE,
      replacements: { no_kmk, thang },
    });

    // Clear related cache
    const cachePattern = `kmk_dau_${no_kmk}_${thang}`;
    cache.del(cachePattern);

    return res.json({
      success: true,
      message: "KMK DAU deleted successfully",
    });
  } catch (error: any) {
    logger.error(`Error deleting KMK DAU: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Create KMK DAU
 */
export const createKmkDau = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const data = req.body as KmkBody;

    if (!data.no_kmk || !data.thang) {
      return res.status(400).json({
        success: false,
        message: "no_kmk and thang are required",
      });
    }

    const sql = `
      INSERT INTO tkd25.ref_kmk_dau 
      (no_kmk, thang, kdkppn, kdpemda, jan, peb, mar, apr, mei, jun, jul, ags, sep, okt, nov, des, created_at)
      VALUES 
      (:no_kmk, :thang, :kdkppn, :kdpemda, :jan, :peb, :mar, :apr, :mei, :jun, :jul, :ags, :sep, :okt, :nov, :des, NOW())
      ON DUPLICATE KEY UPDATE
      jan = VALUES(jan), peb = VALUES(peb), mar = VALUES(mar), apr = VALUES(apr),
      mei = VALUES(mei), jun = VALUES(jun), jul = VALUES(jul), ags = VALUES(ags),
      sep = VALUES(sep), okt = VALUES(okt), nov = VALUES(nov), des = VALUES(des),
      updated_at = NOW()
    `;

    const replacements = {
      no_kmk: data.no_kmk,
      thang: data.thang,
      kdkppn: data.kdkppn || null,
      kdpemda: data.kdpemda || null,
      jan: (data.jan || 0) * 1000000,
      peb: (data.peb || 0) * 1000000,
      mar: (data.mar || 0) * 1000000,
      apr: (data.apr || 0) * 1000000,
      mei: (data.mei || 0) * 1000000,
      jun: (data.jun || 0) * 1000000,
      jul: (data.jul || 0) * 1000000,
      ags: (data.ags || 0) * 1000000,
      sep: (data.sep || 0) * 1000000,
      okt: (data.okt || 0) * 1000000,
      nov: (data.nov || 0) * 1000000,
      des: (data.des || 0) * 1000000,
    };

    logger.info("Creating KMK DAU", replacements);

    await sequelizeTKD25.query(sql, {
      type: QueryTypes.INSERT,
      replacements,
    });

    // Clear related cache
    cache.flushAll();

    return res.status(201).json({
      success: true,
      message: "KMK DAU created successfully",
    });
  } catch (error: any) {
    logger.error(`Error creating KMK DAU: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get DAU Penundaan Cabut by Pemda
 */
export const getDauPenundaanCabutByPemda = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { kdpemda } = req.query as { kdpemda?: string };
    if (!kdpemda) {
      return res.status(400).json({ success: false, message: "kdpemda is required" });
    }

    const cacheKey = `dau_penundaan_cabut_${kdpemda}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached });
    }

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

    cache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching DAU Penundaan Cabut by Pemda: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get KMK Penundaan list
 */
export const getKmkPenundaanList = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { no_kmk, thang } = req.query as { no_kmk?: string; thang?: string };
    if (!no_kmk) {
      return res.status(400).json({ success: false, message: "no_kmk is required" });
    }

    const cacheKey = `kmk_penundaan_${no_kmk}_${thang || 'all'}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached });
    }

    const whereParts = ["TRIM(a.no_kmk) = :no_kmk"];
    const replacements: Record<string, any> = { no_kmk };
    if (thang) { whereParts.push("a.thang = :thang"); replacements.thang = thang; }
    const sql = `
      SELECT 
        a.kdkppn,
        a.kdpemda,
        a.no_kmk,
        a.thang,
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
        b.nmkppn,
        c.nmpemda
      FROM tkd25.ref_kmk_penundaan a
      LEFT JOIN tkd25.alokasi_bulanan b ON a.kdkppn = b.kdkppn
      LEFT JOIN tkd25.m_dau_24 c ON a.kdkppn = c.kdkppn AND a.kdpemda = c.kdpemda
      WHERE ${whereParts.join(" AND ")}
      ORDER BY a.kdkppn, a.kdpemda
    `;

    logger.info("Executing KMK Penundaan list query", { no_kmk, thang: thang || undefined });

    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements,
    });

    cache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching KMK Penundaan list: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Create KMK Cabut
 */
export const createKmkCabut = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const data = req.body as KmkBody;

    if (!data.no_kmk || !data.thang) {
      return res.status(400).json({
        success: false,
        message: "no_kmk and thang are required",
      });
    }

    const sql = `
      INSERT INTO tkd25.ref_kmk_cabut 
      (no_kmk, thang, kdkppn, kdpemda, jan, peb, mar, apr, mei, jun, jul, ags, sep, okt, nov, des, created_at)
      VALUES 
      (:no_kmk, :thang, :kdkppn, :kdpemda, :jan, :peb, :mar, :apr, :mei, :jun, :jul, :ags, :sep, :okt, :nov, :des, NOW())
      ON DUPLICATE KEY UPDATE
      jan = VALUES(jan), peb = VALUES(peb), mar = VALUES(mar), apr = VALUES(apr),
      mei = VALUES(mei), jun = VALUES(jun), jul = VALUES(jul), ags = VALUES(ags),
      sep = VALUES(sep), okt = VALUES(okt), nov = VALUES(nov), des = VALUES(des),
      updated_at = NOW()
    `;

    const replacements = {
      no_kmk: data.no_kmk,
      thang: data.thang,
      kdkppn: data.kdkppn || null,
      kdpemda: data.kdpemda || null,
      jan: (data.jan || 0) * 1000000,
      peb: (data.peb || 0) * 1000000,
      mar: (data.mar || 0) * 1000000,
      apr: (data.apr || 0) * 1000000,
      mei: (data.mei || 0) * 1000000,
      jun: (data.jun || 0) * 1000000,
      jul: (data.jul || 0) * 1000000,
      ags: (data.ags || 0) * 1000000,
      sep: (data.sep || 0) * 1000000,
      okt: (data.okt || 0) * 1000000,
      nov: (data.nov || 0) * 1000000,
      des: (data.des || 0) * 1000000,
    };

    logger.info("Creating KMK Cabut", replacements);

    await sequelizeTKD25.query(sql, {
      type: QueryTypes.INSERT,
      replacements,
    });

    // Clear related cache
    cache.flushAll();

    return res.status(201).json({
      success: true,
      message: "KMK Cabut created successfully",
    });
  } catch (error: any) {
    logger.error(`Error creating KMK Cabut: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get dasar penundaan options
 */
export const getDasarPenundaanOptions = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const cacheKey = "dasar_penundaan_options";
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached });
    }

    // Return distinct list of no_kmk values available for penundaan (aligns with frontend expectations)
    const sql = `
      SELECT DISTINCT 
        TRIM(no_kmk) AS no_kmk
      FROM tkd25.ref_kmk_penundaan
      ORDER BY TRIM(no_kmk)
    `;

    logger.info("Executing dasar penundaan options query (no_kmk list)");

    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
    });

    cache.set(cacheKey, rows, 3600); // Cache for 1 hour
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching dasar penundaan options: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get dasar pencabutan options
 */
export const getDasarPencabutanOptions = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const cacheKey = "kmk_dasar_pencabutan_options";
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached });
    }

    logger.info("Executing Dasar Pencabutan options query (attempt no_kmk column)");
    let rows: any[] = [];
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
    } catch (err1: any) {
      logger.warn("Dasar Pencabutan query failed with no_kmk column, retrying kmktunda", { error: err1?.message });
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

    cache.set(cacheKey, rows, 3600);
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching dasar pencabutan options: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get KPPN by No KMK
 */
export const getKppnByNoKmk = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    interface Params { no_kmk?: string }
    interface Row { kdkppn: string; nmkppn: string; no_kmk: string }

    const { no_kmk } = req.query as Params;
    const kmk = (no_kmk || "").toString().trim();

    if (!kmk) {
      return res.status(400).json({
        success: false,
        message: "no_kmk is required",
      });
    }

    const cacheKey = `kmk_kppn_by_${kmk}`;
    const cached = cache.get(cacheKey) as Row[] | undefined;
    if (cached) {
      return res.json({ success: true, data: cached });
    }

    const sql = `
      SELECT DISTINCT a.kdkppn AS kdkppn, c.nmkppn AS nmkppn, TRIM(a.no_kmk) AS no_kmk
      FROM tkd25.ref_kmk_penundaan a
      INNER JOIN tkd25.alokasi_bulanan c ON a.kdkppn = c.kdkppn
      WHERE TRIM(a.no_kmk) = :no_kmk
      ORDER BY a.kdkppn
    `;

    logger.info("Executing KPPN by no_kmk query", { no_kmk: kmk });

    const rows = (await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { no_kmk: kmk },
    })) as Row[];

    cache.set(cacheKey, rows, 1800); // Cache for 30 minutes
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching KPPN by no_kmk: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get Kab/Kota by No KMK
 */
export const getKabKotaByNoKmk = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    interface Params { kppn?: string }
    interface Row { kdkabkota: string; nmkabkota: string }

    const { kppn } = req.query as Params;
    const kppnCode = (kppn || "").toString().trim();

    const cacheKey = `kmk_kabkota_by_${kppnCode || 'all'}`;
    const cached = cache.get(cacheKey) as Row[] | undefined;
    if (cached) {
      return res.json({ success: true, data: cached });
    }

    const sql = `
      SELECT DISTINCT a.kdpemda AS kdkabkota, b.nmpemda AS nmkabkota
      FROM tkd25.ref_kmk_penundaan a
      LEFT JOIN tkd25.m_dau_24 b ON a.kdkppn = b.kdkppn AND a.kdpemda = b.kdpemda
      ${kppnCode ? "WHERE a.kdkppn = :kppn" : ""}
      ORDER BY a.kdpemda
    `;

    logger.info("Executing Kab/Kota by KPPN query", { kppn: kppnCode || undefined });

    const rows = (await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements: kppnCode ? { kppn: kppnCode } : {},
    })) as Row[];

    cache.set(cacheKey, rows, 1800); // Cache for 30 minutes
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching Kab/Kota by KPPN: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get KMK Potongan list
 */
export const getKmkPotonganList = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { no_kmk, thang } = req.query as {
      no_kmk?: string;
      thang?: string;
    };

    if (!no_kmk || !thang) {
      return res.status(400).json({
        success: false,
        message: "no_kmk and thang are required",
      });
    }

    const cacheKey = `kmk_potongan_${no_kmk}_${thang}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached });
    }

    const sql = `
      SELECT 
        a.kdkppn,
        a.kdpemda,
        a.no_kmk,
        a.thang,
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
        b.nmkppn,
        c.nmpemda
      FROM tkd25.ref_kmk_penundaan a
      LEFT JOIN tkd25.alokasi_bulanan b ON a.kdkppn = b.kdkppn
      LEFT JOIN tkd25.m_dau_24 c ON a.kdkppn = c.kdkppn AND a.kdpemda = c.kdpemda
      WHERE TRIM(a.no_kmk) = :no_kmk AND a.thang = :thang
      ORDER BY a.kdkppn, a.kdpemda
    `;

    logger.info("Executing KMK Potongan list query", { no_kmk, thang });

    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { no_kmk, thang },
    });

    cache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching KMK Potongan list: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get KMK Pemotongan list
 */
export const getKmkPemotonganList = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    // Normalize and validate query params (support multiple aliases for robustness)
    const { no_kmk: qNoKmk, thang } = req.query as { no_kmk?: string; thang?: string };
    const rawNoKmk = (
      (qNoKmk as any) ??
      (req.query as any)?.nokmk ??
      (req.query as any)?.noKmk ??
      (req.query as any)?.nomorKmk ??
      ""
    ).toString();
    const no_kmk = rawNoKmk.trim();

    if (!no_kmk) {
      return res.status(400).json({ success: false, message: "no_kmk is required" });
    }

    const cacheKey = `kmk_pemotongan_${no_kmk}_${thang || 'all'}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached });
    }

    const whereParts: string[] = ["TRIM(a.no_kmk) = :no_kmk"];
    const replacements: Record<string, any> = { no_kmk };
    if (thang) { whereParts.push("a.thang = :thang"); replacements.thang = thang; }

    // Detail-level pemotongan data comes from tkd25.detail_kmk_dau
    const sql = `
      SELECT 
        a.id,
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
      LEFT JOIN tkd25.m_dau_24 b ON a.kdkppn = b.kdkppn AND a.kdkabkota = b.kdpemda
      WHERE ${whereParts.join(" AND ")}
      ORDER BY a.kdkppn, a.kdkabkota, a.bulan
    `;

    logger.info("Executing KMK Pemotongan query", { no_kmk, thang: thang || undefined });

    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements,
    });

    cache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching KMK Pemotongan list: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Delete KMK Penundaan
 */
export const deleteKmkPenundaan = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { no_kmk, thang } = req.body as {
      no_kmk?: string;
      thang?: string;
    };

    if (!no_kmk || !thang) {
      return res.status(400).json({
        success: false,
        message: "no_kmk and thang are required",
      });
    }

    const sql = `
      DELETE FROM tkd25.ref_kmk_penundaan 
      WHERE TRIM(no_kmk) = :no_kmk AND thang = :thang
    `;

    logger.info("Executing delete KMK Penundaan query", { no_kmk, thang });

    await sequelizeTKD25.query(sql, {
      type: QueryTypes.DELETE,
      replacements: { no_kmk, thang },
    });

    // Clear related cache
    const cachePattern = `kmk_penundaan_${no_kmk}_${thang}`;
    cache.del(cachePattern);

    return res.json({
      success: true,
      message: "KMK Penundaan deleted successfully",
    });
  } catch (error: any) {
    logger.error(`Error deleting KMK Penundaan: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get KMK Pencabutan by No KMK
 */
export const getKmkPencabutanByNoKmk = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const rawNoKmk = (
      (req.query as any)?.no_kmk ??
      (req.query as any)?.nokmk ??
      (req.query as any)?.noKmk ??
      (req.query as any)?.nomorKmk ??
      ""
    ).toString();
    const no_kmk = rawNoKmk.trim();
    if (!no_kmk) {
      return res.status(400).json({ success: false, message: "no_kmk is required" });
    }

    const cacheKey = `kmk_pencabutan_data_${no_kmk}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached });
    }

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
      LEFT OUTER JOIN (SELECT b.jenis, b.nmjenis FROM tkd25.ref_kmk b) b ON a.jenis = b.jenis
      LEFT OUTER JOIN (SELECT c.id_kriteria, c.nm_kriteria FROM tkd25.ref_kmk_dau_kriteria c) c ON a.kriteria = c.id_kriteria
      LEFT OUTER JOIN (SELECT d.kdkppn, d.kdpemda, d.nmkppn, d.nmpemda FROM tkd25.alokasi_bulanan d) d ON a.kdkppn = d.kdkppn AND a.kdpemda = d.kdpemda
      WHERE a.kdkppn IS NOT NULL AND TRIM(a.no_kmk) = :no_kmk
      GROUP BY a.no_kmk, a.kdkppn, a.kdpemda
      ORDER BY a.id DESC
    `;

    logger.info("Executing KMK Pencabutan data query", { no_kmk });

    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { no_kmk },
    });

    cache.set(cacheKey, rows);
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching KMK Pencabutan by No KMK: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

/**
 * Get reference kode akun options
 */
export const getRefKodeAkunOptions = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { kriteria } = req.query as { kriteria?: string };
    if (!kriteria) {
      return res.status(400).json({ success: false, message: "kriteria is required" });
    }

    const cacheKey = `ref_kode_akun_${kriteria}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached });
    }

    const sql = `
      SELECT jenis_pmk, kriteria, kdakun AS akun, kdsatker, nmakun
      FROM tkd25.ref_detail_potongan
      WHERE kriteria = :kriteria
      ORDER BY kdakun
    `;

    logger.info("Executing reference kode akun options query", { kriteria });

    const rows = await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { kriteria },
    });

    cache.set(cacheKey, rows, 3600); // Cache for 1 hour
    return res.json({ success: true, data: rows });
  } catch (error: any) {
    logger.error(`Error fetching reference kode akun options: ${error.message}`, {
      stack: error.stack,
    });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};