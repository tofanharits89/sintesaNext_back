import { Request, Response } from "express";
import moment from "moment-timezone";
import { QueryTypes } from "sequelize";
import logger from "../../../config/logger.js";
import sequelizeMonev from "../../../config/sequelizeMonev.js";

// ---------------------------------------------------------------------------
// Schema helpers — mirrors tkdTable() logic in transfer-daerah.controller.ts
// ---------------------------------------------------------------------------

/** Returns tkd25 for 2025+, tkd otherwise */
function tkdSchema(year: string | number): string {
  const y = year ? Number(year) : new Date().getFullYear();
  return y >= 2025 ? "tkd25" : "tkd";
}

/** Returns data_omspan25 for 2025+, data_omspan otherwise */
function omspanSchema(year: string | number): string {
  const y = year ? Number(year) : new Date().getFullYear();
  return y >= 2025 ? "data_omspan25" : "data_omspan";
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface OmspanItem {
  THANG?: string;
  TANGGAL_ND?: string;
  COA?: string;
  [key: string]: any;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function parseOmspanDate(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const parsed = moment.tz(raw, "DD-MM-YYYY", "Asia/Jakarta");
  return parsed.isValid() ? parsed.format("YYYY-MM-DD") : null;
}

// ---------------------------------------------------------------------------
// Controllers
// ---------------------------------------------------------------------------

/**
 * POST /transfer-daerah/omspan/pemotongan
 * Simpan data pemotongan OMSPAN (batch dari frontend).
 * Query: ?thang=2026
 */
export const simpanPemotonganOmspan = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const items: OmspanItem[] = Array.isArray(req.body) ? req.body : [req.body];
    if (items.length === 0) {
      res.status(400).json({ msg: "Body kosong" });
      return;
    }

    const thang = (req.query.thang as string) || String(new Date().getFullYear());
    const schema = omspanSchema(thang);

    const mapped = items.map((item) => ({
      ...item,
      THANG: thang,
      TANGGAL_ND: parseOmspanDate(item.TANGGAL_ND),
      AKUN: item.COA ? String(item.COA).substring(11, 17) : "",
    }));

    // Columns persis sesuai DDL data_omspan25.data_pemotongan
    const columns = [
      "THANG", "PERIODE", "GELOMBANG", "KODE_PEMDA", "KODE_KPPN", "KODE_KANWIL",
      "JENIS_TKD", "NILAI_PEMOTONGAN", "NOMOR_ND", "COA", "AKUN", "TANGGAL_ND",
      "NAMA_PERIODE", "NAMA_DETAIL", "NM_LOKASI",
    ];
    const quotedCols = columns.map((c) => `"${c}"`);

    // Ambil MAX("ID") untuk generate ID sekuensial (tabel tidak punya sequence)
    const maxRows = await sequelizeMonev.query<{ maxid: number }>(
      `SELECT COALESCE(MAX("ID"), 0) AS maxid FROM ${schema}.data_pemotongan`,
      { type: QueryTypes.SELECT },
    );
    let nextId = (maxRows[0]?.maxid ?? 0) + 1;

    for (const row of mapped) {
      const r = row as Record<string, any>;
      const values = [nextId++, ...columns.map((c) => r[c] ?? null)];
      const placeholders = values.map((_, i) => `$${i + 1}`).join(", ");
      await sequelizeMonev.query(
        `INSERT INTO ${schema}.data_pemotongan ("ID", ${quotedCols.join(", ")}) VALUES (${placeholders})`,
        { bind: values, type: QueryTypes.INSERT },
      );
    }

    res.status(201).json({ msg: "Data Pemotongan Berhasil Disimpan", totalrows: mapped.length });
  } catch (error: any) {
    logger.error(`simpanPemotonganOmspan: ${error.message}`, { stack: error.stack });
    res.status(500).json({ msg: "Internal Server Error", error: error.message });
  }
};

/**
 * POST /transfer-daerah/omspan/penundaan
 * Simpan data penundaan OMSPAN (batch dari frontend).
 * Query: ?thang=2026
 */
export const simpanPenundaanOmspan = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const items: OmspanItem[] = Array.isArray(req.body) ? req.body : [req.body];
    if (items.length === 0) {
      res.status(400).json({ msg: "Body kosong" });
      return;
    }

    const thang = (req.query.thang as string) || String(new Date().getFullYear());
    const schema = omspanSchema(thang);

    const mapped = items.map((item) => ({
      ...item,
      THANG: thang,
      TANGGAL_ND: parseOmspanDate(item.TANGGAL_ND),
    }));

    // Columns persis sesuai DDL data_omspan25.data_penundaan
    const columns = [
      "THANG", "PERIODE", "GELOMBANG", "KODE_PEMDA", "JENIS_TKD", "NILAI_PENUNDAAN",
      "NOMOR_ND", "TANGGAL_ND", "NAMA_PERIODE", "NAMA_DETAIL", "NM_LOKASI",
      "KODE_KPPN", "KODE_KANWIL",
    ];
    const quotedCols = columns.map((c) => `"${c}"`);

    // Ambil MAX("ID") untuk generate ID sekuensial
    const maxRows = await sequelizeMonev.query<{ maxid: number }>(
      `SELECT COALESCE(MAX("ID"), 0) AS maxid FROM ${schema}.data_penundaan`,
      { type: QueryTypes.SELECT },
    );
    let nextId = (maxRows[0]?.maxid ?? 0) + 1;

    for (const row of mapped) {
      const r = row as Record<string, any>;
      const values = [nextId++, ...columns.map((c) => r[c] ?? null)];
      const placeholders = values.map((_, i) => `$${i + 1}`).join(", ");
      await sequelizeMonev.query(
        `INSERT INTO ${schema}.data_penundaan ("ID", ${quotedCols.join(", ")}) VALUES (${placeholders})`,
        { bind: values, type: QueryTypes.INSERT },
      );
    }

    res.status(201).json({ msg: "Data Penundaan Berhasil Disimpan", totalrowstunda: mapped.length });
  } catch (error: any) {
    logger.error(`simpanPenundaanOmspan: ${error.message}`, { stack: error.stack });
    res.status(500).json({ msg: "Internal Server Error " + error.message });
  }
};

/**
 * DELETE /transfer-daerah/omspan/truncate
 * Hapus data sebelum sinkronisasi ulang dari OMSPAN.
 * Query: ?thang=2026
 */
export const truncateDataOmspan = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const thang = (req.query.thang as string) || String(new Date().getFullYear());
    const schema = omspanSchema(thang);

    await sequelizeMonev.query(`TRUNCATE TABLE ${schema}.data_penundaan`, { type: QueryTypes.RAW });
    await sequelizeMonev.query(`TRUNCATE TABLE ${schema}.data_pemotongan`, { type: QueryTypes.RAW });

    res.status(200).json({ msg: "Data berhasil dihapus" });
  } catch (error: any) {
    logger.error(`truncateDataOmspan: ${error.message}`, { stack: error.stack });
    res.status(500).json({ msg: "Gagal menghapus data", error: error.message });
  }
};

/**
 * GET /transfer-daerah/omspan/update-info
 * Tanggal update terakhir data pemotongan.
 * Query: ?thang=2026
 */
export const getUpdateInfoOmspan = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const thang = (req.query.thang as string) || String(new Date().getFullYear());
    const schema = omspanSchema(thang);

    const rows = await sequelizeMonev.query<{ updatedat: Date }>(
      `SELECT updatedat FROM ${schema}.data_pemotongan ORDER BY updatedat DESC LIMIT 1`,
      { type: QueryTypes.SELECT },
    );

    if (!rows || rows.length === 0) {
      res.status(404).json({ msg: "Data Potongan Not Found" });
      return;
    }

    const currentDate = moment(rows[0].updatedat)
      .tz("Asia/Jakarta")
      .format("DD-MM-YYYY HH:mm:ss");

    res.json({ tgupdate: currentDate });
  } catch (error: any) {
    logger.error(`getUpdateInfoOmspan: ${error.message}`, { stack: error.stack });
    res.status(500).json({ msg: "Internal Server Error" });
  }
};

/**
 * GET /transfer-daerah/omspan/rekon-live
 * Detail rekon sintesa vs OMSPAN untuk modal.
 * Query: thang, kdpemda, kdkppn, bulan
 */
export const getRekonOmspanLive = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const { thang, kdpemda, kdkppn, bulan } = req.query as Record<string, string>;

    if (!thang || !kdpemda || !kdkppn || !bulan) {
      res.status(400).json({ msg: "Parameter thang, kdpemda, kdkppn, bulan wajib diisi" });
      return;
    }

    const tkd = tkdSchema(thang);
    const omspan = omspanSchema(thang);

    const rows = await sequelizeMonev.query(
      `SELECT A.THANG, A.NMBULAN, A.KDKPPN, A.NMKPPN,
       A.KDPEMDA, A.NMPEMDA, A.PAGU, A.ALOKASI_BULAN,
       SUM(A.TUNDA) AS TUNDASINTESA,
       COALESCE(PEN.PENUNDAANOMSPAN, 0) AS PENUNDAANOMSPAN,
       A.CABUT,
       SUM(A.POTONGAN) AS POTONGANSINTESA,
       COALESCE(POT.POTONGANOMSPAN, 0) AS POTONGANOMSPAN,
       SUM(A.SALUR) AS SALURSINTESA
       FROM ${tkd}.rekap A
       LEFT OUTER JOIN (
         SELECT B."THANG", B."KODE_PEMDA", B."PERIODE", B."KODE_KPPN", SUM(B."NILAI_PEMOTONGAN") AS POTONGANOMSPAN
         FROM ${omspan}.data_pemotongan B
         GROUP BY B."THANG", B."KODE_PEMDA", B."PERIODE", B."KODE_KPPN"
       ) POT ON A.KDPEMDA = POT."KODE_PEMDA" AND A.KDKPPN = POT."KODE_KPPN" AND A.BULAN = POT."PERIODE"
       LEFT OUTER JOIN (
         SELECT C."THANG", C."KODE_PEMDA", C."PERIODE", C."KODE_KPPN", SUM(C."NILAI_PENUNDAAN") AS PENUNDAANOMSPAN
         FROM ${omspan}.data_penundaan C
         GROUP BY C."THANG", C."KODE_PEMDA", C."PERIODE", C."KODE_KPPN"
       ) PEN ON A.KDPEMDA = PEN."KODE_PEMDA" AND A.KDKPPN = PEN."KODE_KPPN" AND A.BULAN = PEN."PERIODE"
       WHERE A.THANG = :thang AND A.KDPEMDA = :kdpemda AND A.KDKPPN = :kdkppn AND A.BULAN = :bulan
       GROUP BY
         A.THANG, A.BULAN, A.NMBULAN,
         A.KDKPPN, A.NMKPPN,
         A.KDPEMDA, A.NMPEMDA,
         A.PAGU, A.ALOKASI_BULAN, A.CABUT,
         POT.POTONGANOMSPAN, PEN.PENUNDAANOMSPAN
       ORDER BY A.BULAN, A.KDKPPN, A.KDPEMDA`,
      { replacements: { thang, kdpemda, kdkppn, bulan }, type: QueryTypes.SELECT },
    );

    res.json({ data: rows });
  } catch (error: any) {
    logger.error(`getRekonOmspanLive: ${error.message}`, { stack: error.stack });
    res.status(500).json({ msg: "Internal Server Error", error: error.message });
  }
};

/**
 * GET /transfer-daerah/omspan/rekon-potongan
 * Detail per akun potongan untuk sub-tabel modal.
 * Query: thang, kdpemda, kdkppn, bulan
 */
export const getRekonPotonganOmspan = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const { thang, kdpemda, kdkppn, bulan } = req.query as Record<string, string>;

    if (!thang || !kdpemda || !kdkppn || !bulan) {
      res.status(400).json({ msg: "Parameter thang, kdpemda, kdkppn, bulan wajib diisi" });
      return;
    }

    const omspan = omspanSchema(thang);

    const rows = await sequelizeMonev.query(
      `SELECT a.thang, a.bulan, a.kdkppn, a.kdpemda,
       a.akun_pusat, a.akun_omspan, a.nilai_omspan, a.nilai_pusat
       FROM ${omspan}.rekon_potongan a
       WHERE a.thang = :thang AND a.kdpemda = :kdpemda AND a.kdkppn = :kdkppn AND a.bulan = :bulan`,
      { replacements: { thang, kdpemda, kdkppn, bulan }, type: QueryTypes.SELECT },
    );

    res.json({ result: rows });
  } catch (error: any) {
    logger.error(`getRekonPotonganOmspan: ${error.message}`, { stack: error.stack });
    res.status(500).json({ msg: "Internal Server Error", error: error.message });
  }
};

/**
 * GET /transfer-daerah/omspan/rekap
 * Daftar rekap rekonsilisasi (tabel utama).
 * Query: thang, kdpemda, kdkppn, bulan, bedadata ("" | "00" | "01")
 */
export const getRekapRekonOmspan = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const { thang, kdpemda, kdkppn, bulan, bedadata } = req.query as Record<string, string>;

    const effectiveThang = thang || String(new Date().getFullYear());
    const tkd = tkdSchema(effectiveThang);
    const omspan = omspanSchema(effectiveThang);

    const conditions: string[] = ["a.thang = :thang"];
    const replacements: Record<string, string> = { thang: effectiveThang };

    if (kdpemda) { conditions.push("a.kdpemda = :kdpemda"); replacements.kdpemda = kdpemda; }
    if (kdkppn)  { conditions.push("a.kdkppn = :kdkppn");  replacements.kdkppn = kdkppn; }
    if (bulan && bulan !== "00") { conditions.push("a.bulan = :bulan"); replacements.bulan = bulan; }

    const bedaCondition =
      bedadata === "00" ? "AND b.periode IS NULL" :
      bedadata === "01" ? "AND b.periode IS NOT NULL" : "";

    const rows = await sequelizeMonev.query(
      `SELECT a.thang, a.bulan, a.nmbulan, a.kdkppn, a.kdpemda, a.nmpemda, a.nmkppn,
       a.pagu, a.alokasi_bulan, a.tunda, a.cabut, a.potongan, a.salur, b.periode AS beda
       FROM ${tkd}.rekap a
       LEFT JOIN ${omspan}.data_beda b
         ON a.kdpemda = b.kdpemda AND a.thang = b.thang AND a.bulan = b.periode
       WHERE ${conditions.join(" AND ")} ${bedaCondition}
       ORDER BY a.bulan, a.kdkppn, a.kdpemda`,
      { replacements, type: QueryTypes.SELECT },
    );

    res.json({ result: rows });
  } catch (error: any) {
    logger.error(`getRekapRekonOmspan: ${error.message}`, { stack: error.stack });
    res.status(500).json({ msg: "Internal Server Error", error: error.message });
  }
};
