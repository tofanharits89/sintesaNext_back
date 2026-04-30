import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";
import logger from "../../../config/logger.js";
import type { AuthUser } from "../../../utils/userContext.js";
import type {
  ProfileQueryParams,
  DipaRow,
  JenbelRow,
  ProgramRow,
  PerbandinganRow,
  RpdRow,
  SatkerRow,
  TrenRow,
  BkpkRow,
  DukmanRow,
  TrenJenbelRow,
  IkpaRow,
} from "../types/profile.types.js";

// ─── Input validation ─────────────────────────────────────────────────────────

/** Allow only digits/letters — prevents SQL injection in literal values. */
const SAFE_CODE = /^[0-9A-Za-z]{1,10}$/;
const SAFE_YEAR = /^[0-9]{4}$/;

function assertSafe(value: string, name: string): void {
  if (!SAFE_CODE.test(value)) {
    throw Object.assign(new Error(`Invalid ${name}: ${value}`), { statusCode: 400 });
  }
}

function assertYear(value: string): void {
  if (!SAFE_YEAR.test(value)) {
    throw Object.assign(new Error(`Invalid thang: ${value}`), { statusCode: 400 });
  }
}

function validateParams(p: ProfileQueryParams): void {
  assertYear(p.thang);
  assertSafe(p.dept, "dept");
  assertSafe(p.unit, "unit");
  assertSafe(p.prov, "prov");
}

// ─── Role-based WHERE clause ──────────────────────────────────────────────────

function buildRoleWhere(user: AuthUser): string {
  if (user.role === "kppn") {
    if (!user.kdkppn) throw Object.assign(new Error("Missing kdkppn"), { statusCode: 403 });
    const safe = user.kdkppn.replace(/'/g, "''");
    return `kdkppn = '${safe}'`;
  }
  if (user.role === "kanwil_djpb") {
    if (!user.kdkanwil) throw Object.assign(new Error("Missing kdkanwil"), { statusCode: 403 });
    const safe = user.kdkanwil.replace(/'/g, "''");
    return `kdkanwil = '${safe}'`;
  }
  return "";
}

/** Combine multiple WHERE conditions (all already safe). */
function joinWhere(...conditions: string[]): string {
  const parts = conditions.filter(Boolean);
  return parts.length > 0 ? parts.join(" AND ") : "";
}

/** Produce full WHERE clause string (includes leading AND if non-empty). */
function andWhere(cond: string): string {
  return cond ? ` AND ${cond}` : "";
}

// ─── Helper: execute query ────────────────────────────────────────────────────

async function run<T extends object>(sql: string): Promise<T[]> {
  logger.debug(`[profile] SQL: ${sql.substring(0, 300)}`);
  return sequelizeMonev.query(sql, { type: QueryTypes.SELECT }) as Promise<T[]>;
}

// ─── DIPA summary ─────────────────────────────────────────────────────────────

export async function fetchDipa(p: ProfileQueryParams, user: AuthUser): Promise<DipaRow[]> {
  validateParams(p);
  const roleWhere = buildRoleWhere(user);

  let groupBy = "thang";
  let conds = [`kddept <> '999'`, `thang = '${p.thang}'`];
  if (roleWhere) conds.push(roleWhere);
  if (p.dept !== "000") {
    conds.push(`kddept = '${p.dept}'`);
    groupBy += ",kddept";
  }
  if (p.unit !== "00") {
    conds.push(`kdunit = '${p.unit}'`);
    groupBy += ",kdunit";
  }
  if (p.prov !== "00") {
    conds.push(`kdkanwil = '${p.prov}'`);
    groupBy += ",kdkanwil";
  }

  const sql = `
    SELECT kddept, kdunit, kdkanwil,
      SUM(jml) AS jumlahdipa,
      SUM(pagu)/1000000000000 AS pagu,
      SUM(realisasi)/1000000000000 AS realisasi,
      SUM(blokir)/1000000000000 AS blokir
    FROM dashboard_v3.dipa_satker_rekap
    WHERE ${conds.join(" AND ")}
    GROUP BY ${groupBy}
  `;
  return run<DipaRow>(sql);
}

// ─── Jenis belanja ────────────────────────────────────────────────────────────

export async function fetchJenbel(p: ProfileQueryParams, user: AuthUser): Promise<JenbelRow[]> {
  validateParams(p);
  const roleWhere = buildRoleWhere(user);

  let groupBy = "thang, left(kdbkpk,2)";
  let conds = [`kddept <> '999'`, `thang = '${p.thang}'`];
  if (roleWhere) conds.push(roleWhere);
  if (p.dept !== "000") {
    conds.push(`kddept = '${p.dept}'`);
    groupBy += ",kddept";
  }
  if (p.unit !== "00") {
    conds.push(`kdunit = '${p.unit}'`);
    groupBy += ",kdunit";
  }
  if (p.prov !== "00") {
    conds.push(`kdkanwil = '${p.prov}'`);
    groupBy += ",kdkanwil";
  }

  const sql = `
    SELECT kddept, kdunit, kdkanwil,
      left(kdbkpk,2) AS jenbel,
      SUM(real1+real2+real3+real4+real5+real6+real7+real8+real9+real10+real11+real12)
        / NULLIF(SUM(pagu),0) * 100 AS persen
    FROM dashboard_v3.pagu_real_dashboard
    WHERE ${conds.join(" AND ")}
    GROUP BY ${groupBy}
  `;
  return run<JenbelRow>(sql);
}

// ─── Program ──────────────────────────────────────────────────────────────────

export async function fetchProgram(p: ProfileQueryParams, user: AuthUser): Promise<ProgramRow[]> {
  validateParams(p);
  const roleWhere = buildRoleWhere(user);

  let conds = [`a.kddept <> '999'`, `a.thang = '${p.thang}'`];
  if (roleWhere) conds.push(roleWhere.replace(/\b(kddept|kdunit|kdkanwil|kdkppn)\b/g, "a.$1"));
  if (p.dept !== "000") conds.push(`a.kddept = '${p.dept}'`);
  if (p.unit !== "00") conds.push(`a.kdunit = '${p.unit}'`);
  if (p.prov !== "00") conds.push(`a.kdkanwil = '${p.prov}'`);

  const sql = `
    SELECT a.thang, a.kddept, a.kdunit, a.kdprogram, b.nmprogram,
      ROUND(SUM(a.real1+a.real2+a.real3+a.real4+a.real5+a.real6+
               a.real7+a.real8+a.real9+a.real10+a.real11+a.real12)/1000000000000, 2) AS realisasi,
      ROUND((SUM(a.real1+a.real2+a.real3+a.real4+a.real5+a.real6+
                 a.real7+a.real8+a.real9+a.real10+a.real11+a.real12)
             / NULLIF(SUM(a.pagu),0)) * 100, 2) AS persentase
    FROM dashboard_v3.pagu_real_dashboard a
    LEFT JOIN dbref.t_program_${p.thang} b
      ON a.kddept = b.kddept AND a.kdunit = b.kdunit AND a.kdprogram = b.kdprogram
    WHERE ${conds.join(" AND ")}
    GROUP BY a.kdprogram, a.kddept, a.kdunit, a.thang, b.nmprogram
    ORDER BY persentase DESC
    LIMIT 20
  `;
  return run<ProgramRow>(sql);
}

// ─── Perbandingan 3 tahun ─────────────────────────────────────────────────────

export async function fetchPerbandingan(
  p: ProfileQueryParams,
  user: AuthUser,
): Promise<PerbandinganRow[]> {
  validateParams(p);
  const roleWhere = buildRoleWhere(user);
  const thangN = parseInt(p.thang, 10);

  let groupBy = "thang";
  let conds = [`kddept <> '999'`, `thang BETWEEN '${thangN - 2}' AND '${p.thang}'`];
  if (roleWhere) conds.push(roleWhere);
  if (p.dept !== "000") {
    conds.push(`kddept = '${p.dept}'`);
    groupBy += ",kddept";
  }
  if (p.unit !== "00") {
    conds.push(`kdunit = '${p.unit}'`);
    groupBy += ",kdunit";
  }
  if (p.prov !== "00") {
    conds.push(`kdkanwil = '${p.prov}'`);
    groupBy += ",kdkanwil";
  }

  const sql = `
    SELECT kddept, kdunit, kdkanwil, thang,
      SUM(real1+real2+real3+real4+real5+real6+real7+real8+real9+real10+real11+real12)
        / NULLIF(SUM(pagu),0) * 100 AS persen
    FROM dashboard_v3.pagu_real_dashboard
    WHERE ${conds.join(" AND ")}
    GROUP BY ${groupBy}
  `;
  return run<PerbandinganRow>(sql);
}

// ─── RPD ──────────────────────────────────────────────────────────────────────

export async function fetchRpd(p: ProfileQueryParams, user: AuthUser): Promise<RpdRow[]> {
  validateParams(p);
  const roleWhere = buildRoleWhere(user);

  let groupBy = "thang";
  let conds = [`kddept <> '999'`, `thang = '${p.thang}'`];
  if (roleWhere) conds.push(roleWhere);
  if (p.dept !== "000") {
    conds.push(`kddept = '${p.dept}'`);
    groupBy += ",kddept";
  }
  if (p.unit !== "00") {
    conds.push(`kdunit = '${p.unit}'`);
    groupBy += ",kdunit";
  }
  if (p.prov !== "00") {
    conds.push(`kdkanwil = '${p.prov}'`);
    groupBy += ",kdkanwil";
  }

  const sql = `
    SELECT kddept, kdunit, kdkanwil, thang,
      SUM(renc1)/1000000000000 AS renc1, SUM(real1)/1000000000000 AS real1,
      SUM(renc2)/1000000000000 AS renc2, SUM(real2)/1000000000000 AS real2,
      SUM(renc3)/1000000000000 AS renc3, SUM(real3)/1000000000000 AS real3,
      SUM(renc4)/1000000000000 AS renc4, SUM(real4)/1000000000000 AS real4,
      SUM(renc5)/1000000000000 AS renc5, SUM(real5)/1000000000000 AS real5,
      SUM(renc6)/1000000000000 AS renc6, SUM(real6)/1000000000000 AS real6,
      SUM(renc7)/1000000000000 AS renc7, SUM(real7)/1000000000000 AS real7,
      SUM(renc8)/1000000000000 AS renc8, SUM(real8)/1000000000000 AS real8,
      SUM(renc9)/1000000000000 AS renc9, SUM(real9)/1000000000000 AS real9,
      SUM(renc10)/1000000000000 AS renc10, SUM(real10)/1000000000000 AS real10,
      SUM(renc11)/1000000000000 AS renc11, SUM(real11)/1000000000000 AS real11,
      SUM(renc12)/1000000000000 AS renc12, SUM(real12)/1000000000000 AS real12
    FROM dashboard_v3.rencana_real_harian_output
    WHERE ${conds.join(" AND ")}
    GROUP BY ${groupBy}
  `;
  return run<RpdRow>(sql);
}

// ─── Top Satker ───────────────────────────────────────────────────────────────

export async function fetchSatker(p: ProfileQueryParams, user: AuthUser): Promise<SatkerRow[]> {
  validateParams(p);
  const roleWhere = buildRoleWhere(user);

  let groupBy = "thang, kdsatker";
  let conds = [`kddept <> '999'`, `thang = '${p.thang}'`];
  if (roleWhere) conds.push(roleWhere);
  if (p.dept !== "000") {
    conds.push(`kddept = '${p.dept}'`);
    groupBy += ",kddept";
  }
  if (p.unit !== "00") {
    conds.push(`kdunit = '${p.unit}'`);
    groupBy += ",kdunit";
  }
  if (p.prov !== "00") {
    conds.push(`kdkanwil = '${p.prov}'`);
    groupBy += ",kdkanwil";
  }

  const sql = `
    SELECT kddept, kdunit, kdkanwil, thang, kdsatker,
      SUM(real1+real2+real3+real4+real5+real6+real7+real8+real9+real10+real11+real12)
        / 1000000000000 AS realisasi
    FROM dashboard_v3.pagu_real_dashboard
    WHERE ${conds.join(" AND ")}
    GROUP BY ${groupBy}
    ORDER BY realisasi DESC
    LIMIT 5
  `;
  return run<SatkerRow>(sql);
}

// ─── Tren realisasi bulanan ───────────────────────────────────────────────────

export async function fetchTren(p: ProfileQueryParams, user: AuthUser): Promise<TrenRow[]> {
  validateParams(p);
  const roleWhere = buildRoleWhere(user);
  const thangN = parseInt(p.thang, 10);

  let groupBy = "thang";
  let conds = [`kddept <> '999'`, `thang BETWEEN '${thangN - 2}' AND '${p.thang}'`];
  if (roleWhere) conds.push(roleWhere);
  if (p.dept !== "000") {
    conds.push(`kddept = '${p.dept}'`);
    groupBy += ",kddept";
  }
  if (p.unit !== "00") {
    conds.push(`kdunit = '${p.unit}'`);
    groupBy += ",kdunit";
  }
  if (p.prov !== "00") {
    conds.push(`kdkanwil = '${p.prov}'`);
    groupBy += ",kdkanwil";
  }

  const sql = `
    SELECT kddept, kdunit, kdkanwil, thang,
      SUM(real1)/NULLIF(SUM(pagu),0)*100 AS jan,
      SUM(real2)/NULLIF(SUM(pagu),0)*100 AS feb,
      SUM(real3)/NULLIF(SUM(pagu),0)*100 AS mar,
      SUM(real4)/NULLIF(SUM(pagu),0)*100 AS apr,
      SUM(real5)/NULLIF(SUM(pagu),0)*100 AS mei,
      SUM(real6)/NULLIF(SUM(pagu),0)*100 AS jun,
      SUM(real7)/NULLIF(SUM(pagu),0)*100 AS jul,
      SUM(real8)/NULLIF(SUM(pagu),0)*100 AS agt,
      SUM(real9)/NULLIF(SUM(pagu),0)*100 AS sep,
      SUM(real10)/NULLIF(SUM(pagu),0)*100 AS okt,
      SUM(real11)/NULLIF(SUM(pagu),0)*100 AS nov,
      SUM(real12)/NULLIF(SUM(pagu),0)*100 AS des
    FROM dashboard_v3.pagu_real_dashboard
    WHERE ${conds.join(" AND ")}
    GROUP BY ${groupBy}
  `;
  return run<TrenRow>(sql);
}

// ─── BKPK breakdown ───────────────────────────────────────────────────────────

export async function fetchBkpk(p: ProfileQueryParams, user: AuthUser): Promise<BkpkRow[]> {
  validateParams(p);
  const roleWhere = buildRoleWhere(user);

  let groupBy = "thang, kdbkpk";
  let conds = [`kddept <> '999'`, `thang = '${p.thang}'`];
  if (roleWhere) conds.push(roleWhere);
  if (p.dept !== "000") {
    conds.push(`kddept = '${p.dept}'`);
    groupBy += ",kddept";
  }
  if (p.unit !== "00") {
    conds.push(`kdunit = '${p.unit}'`);
    groupBy += ",kdunit";
  }
  if (p.prov !== "00") {
    conds.push(`kdkanwil = '${p.prov}'`);
    groupBy += ",kdkanwil";
  }

  const sql = `
    SELECT kddept, kdunit, kdkanwil, thang, kdbkpk,
      SUM(real1+real2+real3+real4+real5+real6+real7+real8+real9+real10+real11+real12)
        / 1000000000 AS realisasi
    FROM dashboard_v3.pagu_real_dashboard
    WHERE ${conds.join(" AND ")}
    GROUP BY ${groupBy}
    ORDER BY realisasi DESC
    LIMIT 5
  `;
  return run<BkpkRow>(sql);
}

// ─── Dukman vs Teknis ─────────────────────────────────────────────────────────

export async function fetchDukman(p: ProfileQueryParams, user: AuthUser): Promise<DukmanRow[]> {
  validateParams(p);
  const roleWhere = buildRoleWhere(user);
  const thangN = parseInt(p.thang, 10);

  let conds = [`kddept <> '999'`, `thang BETWEEN '${thangN - 2}' AND '${p.thang}'`];
  if (roleWhere) conds.push(roleWhere);
  if (p.dept !== "000") conds.push(`kddept = '${p.dept}'`);
  if (p.unit !== "00") conds.push(`kdunit = '${p.unit}'`);
  if (p.prov !== "00") conds.push(`kdkanwil = '${p.prov}'`);

  const where = conds.join(" AND ");

  const sql = `
    SELECT kddept, kdunit, kdkanwil,
      'pagu_teknis' AS jenis_pagu,
      SUM(CASE WHEN kdprogram = 'WA' THEN pagu ELSE 0 END)
        / NULLIF(SUM(pagu),0) * 100 AS nilai_pagu
    FROM dashboard_v3.pagu_real_dashboard
    WHERE ${where}
    UNION ALL
    SELECT kddept, kdunit, kdkanwil,
      'pagu_non_teknis' AS jenis_pagu,
      SUM(CASE WHEN kdprogram <> 'WA' THEN pagu ELSE 0 END)
        / NULLIF(SUM(pagu),0) * 100 AS nilai_pagu
    FROM dashboard_v3.pagu_real_dashboard
    WHERE ${where}
  `;
  return run<DukmanRow>(sql);
}

// ─── Tren jenis belanja 3 tahun ───────────────────────────────────────────────

export async function fetchTrenJenbel(
  p: ProfileQueryParams,
  user: AuthUser,
): Promise<TrenJenbelRow[]> {
  validateParams(p);
  const roleWhere = buildRoleWhere(user);
  const thangN = parseInt(p.thang, 10);

  let conds = [
    `kddept <> '999'`,
    `LEFT(kdbkpk,1) = '5'`,
    `thang BETWEEN '${thangN - 2}' AND '${p.thang}'`,
  ];
  if (roleWhere) conds.push(roleWhere);
  if (p.dept !== "000") conds.push(`kddept = '${p.dept}'`);
  if (p.unit !== "00") conds.push(`kdunit = '${p.unit}'`);
  if (p.prov !== "00") conds.push(`kdkanwil = '${p.prov}'`);

  // Subquery for total_pagu (same filters minus the kdbkpk restriction)
  const totalConds = [
    `kddept <> '999'`,
    `thang BETWEEN '${thangN - 2}' AND '${p.thang}'`,
    ...(roleWhere ? [roleWhere] : []),
    ...(p.dept !== "000" ? [`kddept = '${p.dept}'`] : []),
    ...(p.unit !== "00" ? [`kdunit = '${p.unit}'`] : []),
    ...(p.prov !== "00" ? [`kdkanwil = '${p.prov}'`] : []),
  ];

  const sql = `
    SELECT a.kddept, a.kdunit, a.kdkanwil,
      LEFT(a.kdbkpk,2) AS kdjenbel,
      SUM(a.pagu) AS pagu_per_jenbel,
      (SUM(a.pagu) / NULLIF(total.total_pagu, 0)) * 100 AS persentase_pagu
    FROM dashboard_v3.pagu_real_dashboard a
    JOIN (
      SELECT SUM(pagu) AS total_pagu
      FROM dashboard_v3.pagu_real_dashboard
      WHERE ${totalConds.join(" AND ")}
    ) AS total ON 1=1
    WHERE ${conds.join(" AND ")}
    GROUP BY LEFT(a.kdbkpk,2), total.total_pagu, a.kddept, a.kdunit, a.kdkanwil
  `;
  return run<TrenJenbelRow>(sql);
}

// ─── IKPA ─────────────────────────────────────────────────────────────────────

export async function fetchIkpa(p: ProfileQueryParams, user: AuthUser): Promise<IkpaRow[]> {
  validateParams(p);
  const thangN = parseInt(p.thang, 10);

  /** Determine which table to use based on filter granularity */
  function resolveTable(year: number): string {
    if (p.dept === "000" && p.unit === "00" && p.prov === "00") {
      return `dashboard_v3.pa_capaian_ik_all_${year}_aspek`;
    }
    if (p.prov !== "00") {
      return `dashboard_v3.pa_capaian_ik_kanwil_${year}_aspek`;
    }
    if (p.unit === "00") {
      return `dashboard_v3.pa_capaian_ik_kl_${year}_aspek`;
    }
    return `dashboard_v3.pa_capaian_ik_es1_${year}_aspek`;
  }

  function resolveWhere(year: number): string {
    const conds: string[] = [];
    if (p.prov !== "00") {
      conds.push(`kdkanwil = '${p.prov}'`);
    } else {
      if (p.dept !== "000") conds.push(`kddept = '${p.dept}'`);
      if (p.unit !== "00") conds.push(`kdunit = '${p.unit}'`);
    }
    return conds.length > 0 ? `WHERE ${conds.join(" AND ")}` : "";
  }

  const table1 = resolveTable(thangN);
  const table2 = resolveTable(thangN - 1);
  const where1 = resolveWhere(thangN);
  const where2 = resolveWhere(thangN - 1);

  const sql = `
    SELECT thang, aspek_kualitas_renc, aspek_kualitas_pelaksanaan, aspek_kualitas_hasil
    FROM ${table1}
    ${where1}
    GROUP BY thang, aspek_kualitas_renc, aspek_kualitas_pelaksanaan, aspek_kualitas_hasil
    UNION ALL
    SELECT thang, aspek_kualitas_renc, aspek_kualitas_pelaksanaan, aspek_kualitas_hasil
    FROM ${table2}
    ${where2}
    GROUP BY thang, aspek_kualitas_renc, aspek_kualitas_pelaksanaan, aspek_kualitas_hasil
  `;
  return run<IkpaRow>(sql);
}
