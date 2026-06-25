import { Request, Response } from "express";
import { Op, QueryTypes } from "sequelize";
import sequelize from "../../../config/sequelizeMonev.js";
import IkuKontrak from "../../../models/Iku-kontrak.js";
import { IkuKontrakQuery, IkuKontrakResponse, IkuKontrakSummaryRow } from "../type/iku-pa.type.js";

// ─── Indeks APBD ──────────────────────────────────────────────────────────────
// Rumus capaian_persen = ((PAD+TKD) − Belanja) / (PAD+TKD) × 100
//   Nilai lebih kecil = belanja lebih besar = lebih efisien (sisa kecil).
//
// Terjemahan formula Excel nested-IF:
//   E3 = capaian_persen  |  F3 = targetGap
//
//   IF E3 < F3  (sisa belanja di bawah target → efisien):
//     Relative Gap = ABS(E3-F3)/F3
//     Relative Gap >= 25% → 5
//     Relative Gap >= 20% → 4.75
//     Relative Gap >= 15% → 4.5
//     Relative Gap >= 10% → 4.25
//     Lainnya             → 4
//
//   IF E3 = F3           → 4
//
//   IF E3 > F3  (sisa belanja melebihi target → kurang efisien):
//     Relative Gap = ABS(E3-F3)/F3
//     Relative Gap > 50% → 2.75
//     Relative Gap > 40% → 3
//     Relative Gap > 30% → 3.25
//     Relative Gap > 20% → 3.5
//     Relative Gap > 10% → 3.75
//     Lainnya             → 4
//
// Target gap:
//   Tw I–III : 30%
//   Tw IV    : 3%  (kecuali Kanwil DKI Jakarta kdkanwil='11' → 30%)
function hitungIndeksApbd(capaian: number, triwulan: number, kdkanwil = ""): number {
  const targetGap = triwulan === 4
    ? (kdkanwil.trim() === "11" ? 30 : 3)
    : 30;

  const relativeGap = Math.abs(capaian - targetGap) / targetGap;

  if (capaian < targetGap) {
    if (relativeGap >= 0.25) return 5;
    if (relativeGap >= 0.20) return 4.75;
    if (relativeGap >= 0.15) return 4.5;
    if (relativeGap >= 0.10) return 4.25;
    return 4;
  }

  if (capaian > targetGap) {
    if (relativeGap > 0.50) return 2.75;
    if (relativeGap > 0.40) return 3;
    if (relativeGap > 0.30) return 3.25;
    if (relativeGap > 0.20) return 3.5;
    if (relativeGap > 0.10) return 3.75;
    return 4;
  }

  return 4;
}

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

/**
 * APBD Map data per kanwil per triwulan.
 * Query param: triwulan = 1|2|3|4 (default 1)
 */
export const getApbdMapData = async (req: Request, res: Response) => {
  try {
    const triwulan = Math.min(4, Math.max(1, parseInt((req.query.triwulan as string) || "1") || 1));

    // Bulan spesifik untuk triwulan ini (bukan kumulatif)
    // Tw1=bulan1-3, Tw2=bulan4-6, Tw3=bulan7-9, Tw4=bulan10-12
    const startMonth = (triwulan - 1) * 3 + 1;
    const endMonth = triwulan * 3;

    // Cek apakah bulan spesifik triwulan ini ada datanya (> 0)
    const twSpecificCols = Array.from(
      { length: 3 },
      (_, i) => `COALESCE(real${startMonth + i}, 0)`
    ).join(" + ");

    const checkResult = await sequelize.query<{ tw_total: string }>(
      `SELECT SUM(${twSpecificCols})::numeric AS tw_total FROM iku.apbd2`,
      { type: QueryTypes.SELECT }
    );
    const twTotal = Number(checkResult[0]?.tw_total ?? 0);

    // Jika tidak ada data untuk triwulan ini, kembalikan result kosong
    if (twTotal === 0) {
      return res.json({ result: [], triwulan, noData: true });
    }

    // Specific months for this triwulan (non-cumulative)
    // Tw1 = real1..real3, Tw2 = real4..real6, Tw3 = real7..real9, Tw4 = real10..real12
    const expr = twSpecificCols;

    const query = `
      WITH rekap_keuangan AS (
        SELECT
          kdkanwil,
          nmkanwil,
          SUM(CASE WHEN akun2 = '41' THEN (${expr}) ELSE 0 END)::numeric AS pad,
          SUM(CASE WHEN akun2 = '42' THEN (${expr}) ELSE 0 END)::numeric AS tkd,
          -- Mengubah akun2='41' & '42' menjadi akun1='4'
          SUM(CASE WHEN akun1 = '4'  THEN (${expr}) ELSE 0 END)::numeric AS pendapatan,
          SUM(CASE WHEN akun1 = '5'  THEN (${expr}) ELSE 0 END)::numeric AS belanja_daerah
        FROM iku.apbd2
        GROUP BY kdkanwil, nmkanwil
      )
      SELECT
        kdkanwil,
        nmkanwil,
        pad,
        tkd,
        pendapatan,
        belanja_daerah,
        ROUND(
          (((pendapatan - belanja_daerah) / NULLIF(pendapatan, 0)) * 100)
        , 2) AS capaian_persen
      FROM rekap_keuangan
      ORDER BY nmkanwil
    `;

    const rows = await sequelize.query<{
      kdkanwil: string;
      nmkanwil: string;
      pad: number;
      tkd: number;
      pendapatan: number;
      belanja_daerah: number;
      capaian_persen: number;
    }>(query, { type: QueryTypes.SELECT });

    const result = rows.map((r) => ({
      ...r,
      indeks: hitungIndeksApbd(Number(r.capaian_persen ?? 0), triwulan, r.kdkanwil),
    }));

    return res.json({ result, triwulan });
  } catch (error: unknown) {
    console.error("[IKU-PA] Error in getApbdMapData:", error);
    return res.status(500).json({ error: "Internal Server Error" });
  }
};

/**
 * Agregat Nasional APBD — semua kanwil digabungkan.
 * Query param: triwulan = 1|2|3|4 (default 1)
 */
export const getApbdNasional = async (req: Request, res: Response) => {
  try {
    const triwulan = Math.min(4, Math.max(1, parseInt((req.query.triwulan as string) || "1") || 1));

    // Bulan spesifik untuk triwulan ini
    const startMonth = (triwulan - 1) * 3 + 1;
    const endMonth = triwulan * 3;

    // Cek apakah bulan spesifik triwulan ini ada datanya
    const twSpecificCols = Array.from(
      { length: 3 },
      (_, i) => `COALESCE(real${startMonth + i}, 0)`
    ).join(" + ");

    const checkResult = await sequelize.query<{ tw_total: string }>(
      `SELECT SUM(${twSpecificCols})::numeric AS tw_total FROM iku.apbd2`,
      { type: QueryTypes.SELECT }
    );
    const twTotal = Number(checkResult[0]?.tw_total ?? 0);

    // Jika tidak ada data untuk triwulan ini, kembalikan null result
    if (twTotal === 0) {
      return res.json({ result: null, triwulan, noData: true });
    }

    // Specific months for this triwulan (non-cumulative)
    // Tw1 = real1..real3, Tw2 = real4..real6, Tw3 = real7..real9, Tw4 = real10..real12
    const expr = twSpecificCols;

    const query = `
      SELECT
        SUM(CASE WHEN akun2 = '41' THEN (${expr}) ELSE 0 END)::numeric AS pad,
        SUM(CASE WHEN akun2 = '42' THEN (${expr}) ELSE 0 END)::numeric AS tkd,
        SUM(CASE WHEN akun1 = '4'  THEN (${expr}) ELSE 0 END)::numeric AS pendapatan,
        SUM(CASE WHEN akun1 = '5'  THEN (${expr}) ELSE 0 END)::numeric AS belanja_daerah,
        SUM(pagu)::numeric AS pagu_total
      FROM iku.apbd2
    `;

    const rows = await sequelize.query<{
      pad: number;
      tkd: number;
      pendapatan: number;
      belanja_daerah: number;
      pagu_total: number;
    }>(query, { type: QueryTypes.SELECT });

    const r = rows[0];
    const pad = Number(r?.pad ?? 0);
    const tkd = Number(r?.tkd ?? 0);
    const pendapatan = Number(r?.pendapatan ?? 0);
    const belanja = Number(r?.belanja_daerah ?? 0);
    const paguTotal = Number(r?.pagu_total ?? 0);
    const capaian_persen = pendapatan > 0
      ? Math.round((((pendapatan) - belanja) / pendapatan) * 10000) / 100
      : 0;

    return res.json({
      result: {
        pad,
        tkd,
        pendapatan,
        belanja_daerah: belanja,
        pagu_total: paguTotal,
        capaian_persen,
        // Nasional tidak ada pengecualian Jakarta, gunakan target default
        indeks: hitungIndeksApbd(capaian_persen, triwulan),
      },
      triwulan,
    });
  } catch (error: unknown) {
    console.error("[IKU-PA] Error in getApbdNasional:", error);
    return res.status(500).json({ error: "Internal Server Error" });
  }
};

/**
 * Detail data per pemda untuk satu kanwil — menampilkan real1..real12 per baris.
 * Query param: kdkanwil (wajib, atau 'nasional' untuk agregat semua kanwil), triwulan = 1|2|3|4 (default 1)
 */
export const getApbdDetailByKanwil = async (req: Request, res: Response) => {
  try {
    const kdkanwil = (req.query.kdkanwil as string)?.trim();
    if (!kdkanwil) {
      return res.status(400).json({ error: "Parameter kdkanwil wajib diisi." });
    }

    const triwulan = Math.min(4, Math.max(1, parseInt((req.query.triwulan as string) || "1") || 1));
    const maxMonth = triwulan * 3; // Tw1→3, Tw2→6, Tw3→9, Tw4→12

    // Bulan spesifik untuk triwulan ini (bukan kumulatif)
    const startMonth = (triwulan - 1) * 3 + 1;
    const twSpecificCols = Array.from(
      { length: 3 },
      (_, i) => `COALESCE(real${startMonth + i}, 0)`
    ).join(" + ");

    // Jika kdkanwil='nasional', agregasi per kanwil (bukan per pemda) tanpa filter wilayah
    const isNasional = kdkanwil.toLowerCase() === "nasional";

    // Cek apakah bulan spesifik triwulan ini ada datanya (filter per kanwil jika bukan nasional)
    const checkWhereClause = isNasional ? "" : `WHERE TRIM(kdkanwil) = TRIM('${kdkanwil.replace(/'/g, "''")}')  `;
    const checkResult = await sequelize.query<{ tw_total: string }>(
      `SELECT SUM(${twSpecificCols})::numeric AS tw_total FROM iku.apbd2 ${checkWhereClause}`,
      { type: QueryTypes.SELECT }
    );
    const twTotal = Number(checkResult[0]?.tw_total ?? 0);

    // Jika tidak ada data untuk triwulan ini, kembalikan result kosong
    if (twTotal === 0) {
      return res.json({ result: [], kdkanwil, triwulan, maxMonth, noData: true });
    }

    const query = isNasional
      ? `
      SELECT
        kdkanwil                            AS kdpemda,
        nmkanwil                            AS nmpemda,
        akun1,
        nmakun1,
        akun2,
        nmakun2,
        SUM(pagu)::numeric                  AS pagu,
        SUM(COALESCE(real1,  0))::numeric   AS real1,
        SUM(COALESCE(real2,  0))::numeric   AS real2,
        SUM(COALESCE(real3,  0))::numeric   AS real3,
        SUM(COALESCE(real4,  0))::numeric   AS real4,
        SUM(COALESCE(real5,  0))::numeric   AS real5,
        SUM(COALESCE(real6,  0))::numeric   AS real6,
        SUM(COALESCE(real7,  0))::numeric   AS real7,
        SUM(COALESCE(real8,  0))::numeric   AS real8,
        SUM(COALESCE(real9,  0))::numeric   AS real9,
        SUM(COALESCE(real10, 0))::numeric   AS real10,
        SUM(COALESCE(real11, 0))::numeric   AS real11,
        SUM(COALESCE(real12, 0))::numeric   AS real12
      FROM iku.apbd2
      GROUP BY kdkanwil, nmkanwil, akun1, nmakun1, akun2, nmakun2
      ORDER BY nmkanwil, akun1, akun2
    `
      : `
      SELECT
        kdpemda,
        nmpemda,
        akun1,
        nmakun1,
        akun2,
        nmakun2,
        SUM(pagu)::numeric                  AS pagu,
        SUM(COALESCE(real1,  0))::numeric   AS real1,
        SUM(COALESCE(real2,  0))::numeric   AS real2,
        SUM(COALESCE(real3,  0))::numeric   AS real3,
        SUM(COALESCE(real4,  0))::numeric   AS real4,
        SUM(COALESCE(real5,  0))::numeric   AS real5,
        SUM(COALESCE(real6,  0))::numeric   AS real6,
        SUM(COALESCE(real7,  0))::numeric   AS real7,
        SUM(COALESCE(real8,  0))::numeric   AS real8,
        SUM(COALESCE(real9,  0))::numeric   AS real9,
        SUM(COALESCE(real10, 0))::numeric   AS real10,
        SUM(COALESCE(real11, 0))::numeric   AS real11,
        SUM(COALESCE(real12, 0))::numeric   AS real12
      FROM iku.apbd2
      WHERE TRIM(kdkanwil) = TRIM(:kdkanwil)
      GROUP BY kdpemda, nmpemda, akun1, nmakun1, akun2, nmakun2
      ORDER BY nmpemda, akun1, akun2
    `;

    type RawRow = {
      kdpemda: string;
      nmpemda: string;
      akun1: string;
      nmakun1: string;
      akun2: string;
      nmakun2: string;
      pagu: number;
      real1: number;
      real2: number;
      real3: number;
      real4: number;
      real5: number;
      real6: number;
      real7: number;
      real8: number;
      real9: number;
      real10: number;
      real11: number;
      real12: number;
    };

    const rows = await sequelize.query<RawRow>(query, {
      type: QueryTypes.SELECT,
      replacements: isNasional ? {} : { kdkanwil },
    });

    const result = rows.map((r) => {
      let realisasi = 0;
      for (let i = startMonth; i <= maxMonth; i++) {
        realisasi += Number((r as Record<string, unknown>)[`real${i}`] ?? 0);
      }
      return {
        kdpemda: r.kdpemda,
        nmpemda: r.nmpemda,
        akun1: r.akun1,
        nmakun1: r.nmakun1,
        akun2: r.akun2,
        nmakun2: r.nmakun2,
        pagu: Number(r.pagu),
        real1: Number(r.real1),
        real2: Number(r.real2),
        real3: Number(r.real3),
        real4: Number(r.real4),
        real5: Number(r.real5),
        real6: Number(r.real6),
        real7: Number(r.real7),
        real8: Number(r.real8),
        real9: Number(r.real9),
        real10: Number(r.real10),
        real11: Number(r.real11),
        real12: Number(r.real12),
        realisasi,
        persen: Number(r.pagu) > 0 ? Math.round((realisasi / Number(r.pagu)) * 10000) / 100 : 0,
      };
    });

    return res.json({ result, kdkanwil, triwulan, maxMonth });
  } catch (error: unknown) {
    console.error("[IKU-PA] Error in getApbdDetailByKanwil:", error);
    return res.status(500).json({ error: "Internal Server Error" });
  }
};
