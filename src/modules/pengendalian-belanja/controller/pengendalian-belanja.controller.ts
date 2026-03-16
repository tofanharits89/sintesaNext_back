import { Request, Response } from "express";
import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";

const CURRENT_YEAR = new Date().getFullYear(); // 2026 at time of writing

export const getPengendalianBelanja = async (req: Request, res: Response) => {
  const tahun = (req.query.tahun as string) || String(CURRENT_YEAR);
  const kddept = (req.query.kddept as string) || "";
  const exclude999 = req.query.exclude999 === "true";

  // Validate year to prevent SQL injection
  if (!/^\d{4}$/.test(tahun)) {
    return res.status(400).json({ error: "Parameter tahun tidak valid" });
  }

  // Dynamic schema/table names based on selected year
  const schema = `monev${tahun}`;
  const tblPaguReal = `pagu_real_detail_harian_${tahun}`;
  const tblKontrak = `pa_kontrak_${tahun}_baru`;
  const tblUptup = `PA_UP_${tahun}_OUTSTANDING`;
  const tblBelumSp2d = `pa_belum_sp2d_kl_${tahun}`;
  const tblSppSpm = `pa_spp_spm_kl_${tahun}`;
  const tblDept = `dbref.t_dept_${tahun}`;

  // Build WHERE clause for each CTE
  const conditions: string[] = [];
  if (kddept) conditions.push(`kddept = '${kddept}'`);
  if (exclude999) conditions.push(`kddept != '999'`);
  const kddeptFilter = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const sql = `
WITH main_aggr AS (
  SELECT
    kddept,
    SUM(pagu) AS pagu,
    SUM(blokir) AS blokir,
    SUM(real1 + real2 + real3 + real4 + real5 + real6 + real7 + real8 + real9 + real10 + real11 + real12) AS realisasi
  FROM ${schema}.${tblPaguReal}
  ${kddeptFilter}
  GROUP BY kddept
),
kontrak_aggr AS (
  SELECT
    kddept,
    SUM(CAST(pagu AS BIGINT)) AS pagu_kontrak,
    SUM(realisasi) AS real_kontrak
  FROM ${schema}.${tblKontrak}
  ${kddeptFilter}
  GROUP BY kddept
),
uptup_aggr AS (
  SELECT
    kddept,
    SUM(rupiah) AS outs_uptup
  FROM ${schema}.${tblUptup}
  ${kddeptFilter}
  GROUP BY kddept
),
belum_sp2d_aggr AS (
  SELECT
    kddept,
    SUM(rupiah) AS belum_sp2d
  FROM ${schema}.${tblBelumSp2d}
  ${kddeptFilter}
  GROUP BY kddept
),
spp_spm_aggr AS (
  SELECT
    kddept,
    SUM(rupiah) AS nilai_spp_spm
  FROM ${schema}.${tblSppSpm}
  ${kddeptFilter}
  GROUP BY kddept
),
base AS (
  SELECT
    m.kddept AS kode_ba,
    d.nmdept AS nama_ba,
    m.pagu,
    m.blokir,
    m.realisasi,
    COALESCE(k.pagu_kontrak, 0) AS pagu_kontrak,
    COALESCE(k.real_kontrak, 0) AS real_kontrak,
    COALESCE(u.outs_uptup, 0) AS outs_uptup,
    COALESCE(b.belum_sp2d, 0) AS belum_sp2d,
    COALESCE(s.nilai_spp_spm, 0) AS nilai_spp_spm
  FROM main_aggr m
  LEFT JOIN kontrak_aggr k ON k.kddept = m.kddept
  LEFT JOIN uptup_aggr u ON u.kddept = m.kddept
  LEFT JOIN belum_sp2d_aggr b ON b.kddept = m.kddept
  LEFT JOIN spp_spm_aggr s ON s.kddept = m.kddept
  LEFT JOIN ${tblDept} d ON d.kddept = m.kddept
)
SELECT
  kode_ba,
  nama_ba,
  ROUND(pagu, 0) AS pagu_dipa,
  ROUND(blokir, 0) AS blokir,
  ROUND(pagu - blokir, 0) AS pagu_dipa_efektif,
  ROUND(realisasi, 0) AS realisasi_basis_kas,
  ROUND(pagu_kontrak, 0) AS pagu_kontrak,
  ROUND(real_kontrak, 0) AS real_kontrak,
  ROUND(pagu_kontrak - real_kontrak, 0) AS outs_kontrak,
  ROUND(outs_uptup, 0) AS outs_uptup,
  ROUND(
    realisasi
    + (pagu_kontrak - real_kontrak)
    + outs_uptup
  , 0) AS total_kas_dan_outstanding,
  ROUND(belum_sp2d, 0) AS belum_sp2d,
  ROUND(nilai_spp_spm, 0) AS nilai_spp_spm,
  ROUND(
    (pagu - blokir)
    - (realisasi + (pagu_kontrak - real_kontrak) + outs_uptup + belum_sp2d + nilai_spp_spm)
  , 0) AS sisa_pagu_efektif
FROM base
ORDER BY kode_ba;
  `;

  try {
    const results = await sequelizeMonev.query(sql, {
      type: QueryTypes.SELECT,
    });

    res.json({ result: results, totalRows: results.length });
  } catch (error: any) {
    console.error("[pengendalian-belanja] query error:", error);
    res.status(500).json({
      error: error?.original?.sqlMessage || error.message || "Database Error",
    });
  }
};
