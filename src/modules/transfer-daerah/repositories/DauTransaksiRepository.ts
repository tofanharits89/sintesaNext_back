import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";

const TKD_SCHEMA = process.env.TKD_SCHEMA || "tkd";
const tkdTable = (name: string, year?: string | number) => {
  const y = year ? Number(year) : new Date().getFullYear();
  const schema = y >= 2025 ? "tkd25" : TKD_SCHEMA;
  return `${schema}.${name}`;
};

// Type definitions
interface DauTransaksiQuery {
  thang?: number;
  kdkppn?: string;
  kdpemda?: string;
  bulan?: number;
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

export class DauTransaksiRepository {
  async findDauTransaksi(query: DauTransaksiQuery) {
    const whereClauses: string[] = [];
    const replacements: Record<string, any> = {};

    // Cast numeric values to strings since PostgreSQL columns are character type
    if (query.thang && Number.isFinite(query.thang)) {
      whereClauses.push("A.THANG = :thang");
      replacements.thang = String(query.thang);
    }
    if (query.kdkppn) {
      whereClauses.push("A.KDKPPN = :kppn");
      replacements.kppn = query.kdkppn;
    }
    if (query.kdpemda) {
      whereClauses.push("A.KDPEMDA = :kabkota");
      replacements.kabkota = query.kdpemda;
    }
    if (query.bulan && Number.isFinite(query.bulan)) {
      whereClauses.push("A.BULAN = :bulan");
      replacements.bulan = String(query.bulan);
    }

    const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(" AND ")}` : "";

    const sql = `
      SELECT
        A.ID as "ID",
        TRIM(A.BULAN) as "BULAN",
        TRIM(A.THANG) as "THANG",
        A.NMBULAN as "NMBULAN",
        TRIM(A.KDKPPN) as "KDKPPN",
        D.NMKPPN as "NMKPPN",
        TRIM(A.KDPEMDA) as "KDPEMDA",
        D.NMPEMDA as "NMPEMDA",
        D.ALOKASI as "ALOKASI",
        SUM(B.NILAI) as "NILAI"
      FROM ${tkdTable("M_TRANSAKSI", query.thang)} A
      LEFT JOIN ${tkdTable("ALOKASI_BULANAN_LIST", query.thang)} D ON A.KDKPPN = D.KDKPPN AND A.BULAN = D.BULAN AND A.KDPEMDA = D.KDPEMDA AND A.THANG = D.THANG
      LEFT JOIN ${tkdTable("DETAIL_KMK_DAU", query.thang)} B ON A.KDKPPN = B.KDKPPN AND A.BULAN = B.BULAN AND A.KDPEMDA = B.KDKABKOTA AND A.THANG = B.THANG
      ${whereSql}
      GROUP BY A.ID, A.BULAN, A.THANG, A.NMBULAN, A.KDKPPN, D.NMKPPN, A.KDPEMDA, D.NMPEMDA, D.ALOKASI
      ORDER BY A.BULAN, A.KDKPPN, A.KDPEMDA
    `;

    return await sequelizeMonev.query(sql, { type: QueryTypes.SELECT, replacements });
  }

  async createDauDetailTransaksi(data: any) {
    const deleteSql = `
      DELETE FROM ${tkdTable("detail_kmk_dau", data.thang)}
      WHERE kdkppn = :kdkppn AND bulan = :bulan AND kdkabkota = :kdpemda AND thang = :thang 
        AND no_kmk = :no_kmk AND kdakun = :kdakun
    `;
    
    await sequelizeMonev.query(deleteSql, {
      type: QueryTypes.DELETE,
      replacements: {
        kdkppn: String(data.kdkppn || ""),
        bulan: String(data.bulan || ""),
        kdpemda: String(data.kdpemda || ""),
        thang: String(data.thang || ""),
        no_kmk: String(data.no_kmk || ""),
        kdakun: String(data.kdakun || "")
      }
    });

    const sql = `
      INSERT INTO ${tkdTable("detail_kmk_dau", data.thang)} 
      (id, thang, bulan, nmbulan, kdkppn, kdkabkota, jenis_kmk, kriteria, no_kmk, kdakun, nilai, kdsatker, kdlokasi, update_data, "createdAt", "updatedAt")
      VALUES 
      ((SELECT COALESCE(MAX(id), 0) + 1 FROM ${tkdTable("detail_kmk_dau", data.thang)}), :thang, :bulan, :nmbulan, :kdkppn, :kdpemda, :jenis_kmk, :kriteria, :no_kmk, :kdakun, :nilai, :kdsatker, :kdlokasi, DATE_TRUNC('second', NOW()), DATE_TRUNC('second', NOW()), DATE_TRUNC('second', NOW()))
    `;

    const replacements = {
      thang: String(data.thang || ""),
      bulan: String(data.bulan || ""),
      nmbulan: String(data.nmbulan || "").toUpperCase(),
      kdkppn: String(data.kdkppn || ""),
      kdpemda: String(data.kdpemda || ""),
      jenis_kmk: String(data.jenis || ""),
      kriteria: String(data.kriteria || ""),
      no_kmk: String(data.no_kmk || ""),
      kdakun: String(data.kdakun || ""),
      nilai: Number(data.nilai || 0),
      kdsatker: String(data.kdsatker || ""),
      kdlokasi: String(data.kdlokasi || "")
    };

    return await sequelizeMonev.query(sql, {
      type: QueryTypes.INSERT,
      replacements,
    });
  }

  async findDauRekapBulanan(kdpemda: string, bulan: string, thang?: string | number) {
    // Input validation - catch invalid values before SQL
    if (!kdpemda || !bulan || kdpemda.trim() === "" || bulan.trim() === "" ||
        kdpemda === "undefined" || kdpemda === "null" ||
        bulan === "undefined" || bulan === "null") {
      throw new Error('Both kdpemda and bulan must be provided with valid values');
    }

    // Validate that we can parse bulan as integer
    const bulanNum = parseInt(bulan.trim());
    if (isNaN(bulanNum) || bulanNum < 1 || bulanNum > 12) {
      throw new Error(`Invalid bulan parameter: must be a number between 1-12, received "${bulan}"`);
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
      FROM ${tkdTable("rekap", thang)}
      WHERE TRIM(kdpemda) = TRIM(:kdpemda)
        AND CAST(TRIM(bulan) AS INTEGER) = :bulanNum
    `;

    return await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { kdpemda: kdpemda.trim(), bulanNum },
    });
  }

  async findDauRekapByPemda(kdpemda: string, thang?: string | number) {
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
      FROM ${tkdTable("rekap", thang)}
      WHERE kdpemda = :kdpemda
      ORDER BY thang, bulan
    `;

    return await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { kdpemda },
    });
  }
}