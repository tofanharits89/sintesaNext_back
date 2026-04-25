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

  async createDauDetailTransaksi(data: DauDetailTransaksiBody) {
    const sql = `
      INSERT INTO ${tkdTable("dau_detail_transaksi", data.thang)}
      (thang, kdkppn, kdpemda, jan, peb, mar, apr, mei, jun, jul, ags, sep, okt, nov, des, created_at)
      VALUES
      (:thang, :kdkppn, :kdpemda, :jan, :peb, :mar, :apr, :mei, :jun, :jul, :ags, :sep, :okt, :nov, :des, DATE_TRUNC('second', NOW()))
      ON CONFLICT (thang, kdkppn, kdpemda) DO UPDATE SET
      jan = EXCLUDED.jan, peb = EXCLUDED.peb, mar = EXCLUDED.mar, apr = EXCLUDED.apr,
      mei = EXCLUDED.mei, jun = EXCLUDED.jun, jul = EXCLUDED.jul, ags = EXCLUDED.ags,
      sep = EXCLUDED.sep, okt = EXCLUDED.okt, nov = EXCLUDED.nov, des = EXCLUDED.des,
      updated_at = DATE_TRUNC('second', NOW())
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