import { Request, Response } from "express";
import { Op, QueryTypes } from "sequelize";
import sequelize from "../../../config/sequelizeMonev.js";
import IkuKontrak from "../../../models/Iku-kontrak.js";
import { IkuKontrakQuery, IkuKontrakResponse, IkuKontrakSummaryRow } from "../type/iku-pa.type.js";

// Mapping triwulan number to periode codes
const triwulanPeriodeMap: Record<string, string[]> = {
  "1": ["01", "02", "03"],
  "2": ["04", "05", "06"],
  "3": ["07", "08", "09"],
  "4": ["10", "11", "12"],
};

/**
 * Hitung indeks berdasarkan selisih persentase aktual vs target.
 * Berlaku untuk Triwulan I-II (dan diasumsikan sama untuk III-IV).
 */
function hitungIndeks(persentaseAktual: number, targetPersentase: number): number {
  const selisih = persentaseAktual - targetPersentase;
  if (selisih > 20) return 5;
  if (selisih > 15) return 4.75;
  if (selisih > 10) return 4.5;
  if (selisih > 5) return 4.25;
  if (selisih >= -5) return 4;
  if (selisih >= -15) return 3.75;
  if (selisih >= -30) return 3.5;
  if (selisih >= -45) return 3.25;
  return 3;
}

export const getIkuKontrakSummary = async (req: Request, res: Response) => {
  try {
    const subdit = (req.query.subdit as string) || "I";
    const triwulan = (req.query.triwulan as string) || "1";
    const targetPersentase = parseFloat((req.query.target as string) ?? "0") || 0;

    const periodes = triwulanPeriodeMap[triwulan];
    if (!periodes) {
      return res.status(400).json({ error: "Triwulan tidak valid. Gunakan 1, 2, 3, atau 4." });
    }

    const periodeList = periodes.map((p) => `'${p}'`).join(", ");

    const query = `
      SELECT
        kddept,
        nmdept,
        subdit,
        jenbel,
        periode,
        SUM(kontrak)::numeric  AS kontrak,
        SUM(pagu)::numeric     AS pagu,
        ROUND(
          (SUM(kontrak) / NULLIF(SUM(pagu), 0)) * 100, 2
        )::numeric             AS persentase
      FROM iku.iku_kontrak
      WHERE subdit = :subdit
        AND periode IN (:periodes)
      GROUP BY kddept, nmdept, subdit, jenbel, periode
      ORDER BY kddept ASC, jenbel ASC
    `;

    const rows = await sequelize.query<IkuKontrakSummaryRow>(query, {
      type: QueryTypes.SELECT,
      replacements: { subdit, periodes },
    });

    const result = rows.map((r) => ({
      ...r,
      indeks: hitungIndeks(Number(r.persentase ?? 0), targetPersentase),
    }));

    return res.json({ result, subdit, triwulan, periodes });
  } catch (error: unknown) {
    console.error("[IKU-PA] Error in getIkuKontrakSummary:", error);
    return res.status(500).json({ error: "Internal Server Error" });
  }
};

/**
 * Mengambil rata-rata indeks semua K/L untuk setiap subdit × triwulan.
 * Digunakan untuk mengisi angka header card secara dinamis.
 *
 * Query param: target (opsional, default 0) — target persentase kontrak
 * Response: { I: [avgTw1, avgTw2, avgTw3, avgTw4], II: [...], ... }
 */
export const getIkuKontrakHeaderAverages = async (req: Request, res: Response) => {
  try {
    const targetPersentase = parseFloat((req.query.target as string) ?? "0") || 0;

    const query = `
      SELECT
        subdit,
        CASE
          WHEN periode IN ('01','02','03') THEN '1'
          WHEN periode IN ('04','05','06') THEN '2'
          WHEN periode IN ('07','08','09') THEN '3'
          ELSE '4'
        END AS triwulan,
        kddept,
        ROUND(
          (SUM(kontrak) / NULLIF(SUM(pagu), 0)) * 100, 2
        )::numeric AS persentase
      FROM iku.iku_kontrak
      GROUP BY subdit, triwulan, kddept
      ORDER BY subdit, triwulan, kddept
    `;

    const rows = await sequelize.query<{
      subdit: string;
      triwulan: string;
      kddept: string;
      persentase: number;
    }>(query, { type: QueryTypes.SELECT });

    // Kelompokkan lalu rata-ratakan indeks per subdit × triwulan
    const acc: Record<string, Record<string, number[]>> = {};
    for (const r of rows) {
      const { subdit, triwulan, persentase } = r;
      if (!acc[subdit]) acc[subdit] = {};
      if (!acc[subdit][triwulan]) acc[subdit][triwulan] = [];
      acc[subdit][triwulan].push(hitungIndeks(Number(persentase ?? 0), targetPersentase));
    }

    const SUBDITS = ["I", "II", "III", "IV"];
    const TRIWULANS = ["1", "2", "3", "4"];

    const averages: Record<string, (number | null)[]> = {};
    for (const s of SUBDITS) {
      averages[s] = TRIWULANS.map((tw) => {
        const vals = acc[s]?.[tw];
        if (!vals || vals.length === 0) return null;
        const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
        return Math.round(avg * 100) / 100;
      });
    }

    return res.json({ averages, target: targetPersentase });
  } catch (error: unknown) {
    console.error("[IKU-PA] Error in getIkuKontrakHeaderAverages:", error);
    return res.status(500).json({ error: "Internal Server Error" });
  }
};

export const getIkuKontrak = async (req: Request, res: Response) => {
  try {
    const {
      subdit,
      seksi,
      kddept,
      kdunit,
      kdsatker,
      jenbel,
      periode,
      search,
      page: pageStr,
      limit: limitStr,
    } = req.query as IkuKontrakQuery;

    const page = parseInt(pageStr ?? "0") || 0;
    const limit = parseInt(limitStr ?? "10") || 10;
    const offset = page * limit;

    const where: Record<string, unknown> = {};

    if (search) {
      where[Op.or as unknown as string] = [
        { nmsatker: { [Op.iLike]: `%${search}%` } },
        { nmdept: { [Op.iLike]: `%${search}%` } },
        { nmunit: { [Op.iLike]: `%${search}%` } },
      ];
    }

    if (subdit) where.subdit = subdit;
    if (seksi) where.seksi = seksi;
    if (kddept) where.kddept = kddept;
    if (kdunit) where.kdunit = kdunit;
    if (kdsatker) where.kdsatker = kdsatker;
    if (jenbel) where.jenbel = jenbel;
    if (periode) where.periode = periode;

    const { count, rows } = await IkuKontrak.findAndCountAll({
      where,
      limit,
      offset,
      order: [["id", "ASC"]],
    });

    const response: IkuKontrakResponse = {
      result: rows,
      page,
      limit,
      totalPages: Math.ceil(count / limit),
      totalRows: count,
    };

    return res.json(response);
  } catch (error: unknown) {
    console.error("[IKU-PA] Error fetching iku_kontrak:", error);
    return res.status(500).json({ error: "Internal Server Error" });
  }
};

/**
 * Detail per K/L: SELECT * FROM iku.iku_kontrak WHERE kddept AND periode AND jenbel
 */
export const getIkuKontrakDetail = async (req: Request, res: Response) => {
  try {
    const kddept = (req.query.kddept as string) || "";
    const periode = (req.query.periode as string) || "";
    const jenbel = (req.query.jenbel as string) || "";

    if (!kddept || !periode || !jenbel) {
      return res.status(400).json({ error: "Parameter kddept, periode, dan jenbel wajib diisi." });
    }

    const query = `
      SELECT
        id, kddept, nmdept, kdunit, nmunit,
        kdsatker, nmsatker, subdit, seksi, jenbel, periode,
        kontrak::numeric AS kontrak,
        pagu::numeric    AS pagu
      FROM iku.iku_kontrak
      WHERE kddept  = :kddept
        AND periode = :periode
        AND jenbel  = :jenbel
      ORDER BY kdsatker ASC
    `;

    const rows = await sequelize.query(query, {
      type: QueryTypes.SELECT,
      replacements: { kddept, periode, jenbel },
    });

    return res.json({ result: rows });
  } catch (error: unknown) {
    console.error("[IKU-PA] Error in getIkuKontrakDetail:", error);
    return res.status(500).json({ error: "Internal Server Error" });
  }
};
