import { QueryTypes } from "sequelize";
import sequelizeTKD25 from "../../../config/sequelizeTKD25.js";
import { DauTransaksiQuery, DauDetailTransaksiBody } from "../types/index.js";

export class DauTransaksiRepository {
  async findDauTransaksi(query: DauTransaksiQuery) {
    const whereClauses: string[] = [];
    const replacements: Record<string, any> = {};

    if (query.thang && Number.isFinite(query.thang)) {
      whereClauses.push("A.THANG = :thang");
      replacements.thang = query.thang;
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
      replacements.bulan = query.bulan;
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
      FROM tkd25.M_TRANSAKSI A
      LEFT JOIN tkd25.ALOKASI_BULANAN_LIST D ON A.KDKPPN = D.KDKPPN AND A.BULAN = D.BULAN AND A.KDPEMDA = D.KDPEMDA
      LEFT JOIN tkd25.DETAIL_KMK_DAU B ON A.KDKPPN = B.KDKPPN AND A.BULAN = B.BULAN AND A.KDPEMDA = B.KDKABKOTA
      ${whereSql}
      GROUP BY A.BULAN, A.KDKPPN, A.KDPEMDA
      ORDER BY A.BULAN, A.KDKPPN, A.KDPEMDA
    `;

    return await sequelizeTKD25.query(sql, { type: QueryTypes.SELECT, replacements });
  }

  async createDauDetailTransaksi(data: DauDetailTransaksiBody) {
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

    return await sequelizeTKD25.query(sql, {
      type: QueryTypes.INSERT,
      replacements,
    });
  }

  async findDauRekapBulanan(kdpemda: string, bulan: string) {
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

    return await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { kdpemda, bulan },
    });
  }

  async findDauRekapByPemda(kdpemda: string) {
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

    return await sequelizeTKD25.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { kdpemda },
    });
  }
}