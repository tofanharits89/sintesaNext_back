import sequelizeMonev from "../../../config/sequelizeMonev.js";
import { QueryTypes } from "sequelize";
import { getKanwilFilter } from "./helpers/kanwilWhere.js";

const DEFAULT_YEAR = "2026";

export async function fetchRealisasiKLPaguTerbesar(kanwil?: string | null, year: string = DEFAULT_YEAR) {
  let whereClause = "WHERE a.kddept <> '999'";
  whereClause += getKanwilFilter(kanwil, 'a');

  const klPaguTerbesarQuery = `
    SELECT
      a.kddept AS kode_kementerian,
      b.nmdept AS nama_kementerian,
      sum(pagu_dipa) AS pagu_dipa,
      sum(real1+real2+real3+real4+real5+real6+real7+real8+real9+real10+real11+real12) AS realisasi
    FROM monev${year}.pagu_real_detail_harian_dipa_apbn_${year} a
    LEFT JOIN dbref.t_dept_${year} b ON a.kddept = b.kddept
    ${whereClause}
    GROUP BY a.kddept, b.nmdept
    ORDER BY sum(pagu_dipa) DESC
    LIMIT 5
  `;

  const results: any[] = await sequelizeMonev.query(klPaguTerbesarQuery, { type: QueryTypes.SELECT });
  return results.map((item: any) => ({
    kode_kementerian: (item as any).kode_kementerian,
    nama_kementerian: (item as any).nama_kementerian || `Kementerian ${(item as any).kode_kementerian}`,
    pagu_dipa: parseInt((item as any).pagu_dipa) || 0,
    realisasi: parseInt((item as any).realisasi) || 0,
  }));
}

export async function fetchRealisasiKLPaguProgramTerbesar(kanwil?: string | null, year: string = DEFAULT_YEAR) {
  let whereClause = "WHERE a.kddept <> '999'";
  whereClause += getKanwilFilter(kanwil, 'a');

  const klPaguProgramTerbesarQuery = `
    SELECT
      a.kdprogram AS kode_program,
      b.nmprogram AS nama_program,
      sum(pagu_dipa) AS pagu_dipa,
      sum(real1+real2+real3+real4+real5+real6+real7+real8+real9+real10+real11+real12) AS realisasi
    FROM monev${year}.pagu_real_detail_harian_dipa_apbn_${year} a
    LEFT JOIN dbref.t_program_${year} b ON a.kddept=b.kddept AND a.kdunit=b.kdunit AND a.kdprogram = b.kdprogram
    ${whereClause}
    GROUP BY a.kdprogram, b.nmprogram
    ORDER BY sum(pagu_dipa) DESC
    LIMIT 5
  `;

  const results: any[] = await sequelizeMonev.query(klPaguProgramTerbesarQuery, {
    type: QueryTypes.SELECT,
  });

  return results.map((item: any) => ({
    kode_program: (item as any).kode_program,
    nama_program: (item as any).nama_program || `Program ${(item as any).kode_program}`,
    pagu_dipa: parseInt((item as any).pagu_dipa) || 0,
    realisasi: parseInt((item as any).realisasi) || 0,
  }));
}

export async function fetchPersentaseRealisasiKL(kanwil?: string | null, year: string = DEFAULT_YEAR) {
  let whereClause = "WHERE a.kddept <> '999' AND LEFT(a.kdakun, 2) IN ('51', '52', '53', '57')";
  const replacements: any = {};
  if (kanwil && kanwil !== "all") {
    whereClause += ` AND a.kdkanwil = :kanwil`;
    replacements.kanwil = kanwil;
  }

  const sql = `
    SELECT
      a.kddept AS kode_ba,
      b.nmdept AS nama_ba,
      (SUM(real1+real2+real3+real4+real5+real6+real7+real8+real9+real10+real11+real12) / NULLIF(SUM(pagu_dipa), 0)) AS persentase
    FROM monev${year}.pagu_real_detail_harian_dipa_apbn_${year} a
    LEFT JOIN dbref.t_dept_${year} b ON a.kddept=b.kddept
    ${whereClause}
    GROUP BY a.kddept, b.nmdept
    HAVING (SUM(real1+real2+real3+real4+real5+real6+real7+real8+real9+real10+real11+real12) / NULLIF(SUM(pagu_dipa), 0)) IS NOT NULL
    ORDER BY a.kddept ASC;
  `;

  const results: any[] = await sequelizeMonev.query(sql, { type: QueryTypes.SELECT, replacements });

  return results.map((item: any) => ({
    kode_ba: String((item as any).kode_ba),
    nama_ba: (item as any).nama_ba || `K/L ${(item as any).kode_ba}`,
    persentase: Math.round((parseFloat((item as any).persentase) * 100 + Number.EPSILON) * 100) / 100,
  }));
}
