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
             MONTH(a.tgl_kmk) AS bulan,
             a.uraian,
             a.filekmk,
             a.no_kmkcabut,
             a.tglcabut,
             a.jenis,
             a.kriteria,
             c.nm_kriteria AS nm_kriteria,
             b.nmjenis AS nmjenis,
             a.status_cabut
      FROM tkd25.ref_kmk_dau a
      LEFT OUTER JOIN (
        SELECT b.jenis, b.nmjenis AS nmjenis
        FROM tkd25.ref_kmk b
      ) b ON a.jenis = b.jenis
      LEFT OUTER JOIN (
        SELECT c.id_kriteria, c.nm_kriteria AS nm_kriteria
        FROM tkd25.ref_kmk_dau_kriteria c
      ) c ON a.kriteria = c.id_kriteria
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
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};
