import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";

const QUERY = `
WITH
-- ==========================================
-- BLOK 1: PERHITUNGAN TAHUN 2025
-- ==========================================
penerima_2025 AS (
    SELECT COALESCE(SUM(nilai), 0)::numeric AS total_orang
    FROM data_bgn_2025.a_mbg_penerima_2025
    WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_penerima_2025)
),
keuangan_2025 AS (
    SELECT
        a.kddept, b.nmdept, a.kdprogram, l.nmprogram,
        ROUND((SUM(
            COALESCE(a.real1, 0) + COALESCE(a.real2, 0) + COALESCE(a.real3, 0) +
            COALESCE(a.real4, 0) + COALESCE(a.real5, 0) + COALESCE(a.real6, 0) +
            COALESCE(a.real7, 0) + COALESCE(a.real8, 0) + COALESCE(a.real9, 0) +
            COALESCE(a.real10, 0) + COALESCE(a.real11, 0) + COALESCE(a.real12, 0)
        ) / 12), 0) AS rata_realisasi_per_bulan
    FROM monev2025.pagu_real_detail_harian_2025 a
    LEFT JOIN dbref.t_dept_2025 b ON a.kddept = b.kddept
    LEFT JOIN dbref.t_program_2025 l ON a.kddept = l.kddept AND a.kdunit = l.kdunit AND a.kdprogram = l.kdprogram
    WHERE a.kddept = '128' AND a.kdprogram = 'DT'
    GROUP BY a.kddept, b.nmdept, a.kdprogram, l.nmprogram
),
hasil_2025 AS (
    SELECT
        '2025' AS tahun,
        k.nmdept,
        k.nmprogram,
        p.total_orang AS penerima_manfaat,
        k.rata_realisasi_per_bulan,
        ROUND((p.total_orang / NULLIF(k.rata_realisasi_per_bulan, 0)) * 100, 2) AS persentase_efektivitas
    FROM penerima_2025 p
    CROSS JOIN keuangan_2025 k
),

-- ==========================================
-- BLOK 2: PERHITUNGAN TAHUN 2026
-- ==========================================
penerima_2026 AS (
    SELECT COALESCE(SUM(nilai), 0)::numeric AS total_orang
    FROM data_bgn_2025.a_mbg_penerima_2026
    WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_penerima_2026)
),
keuangan_2026 AS (
    SELECT
        a.kddept, b.nmdept, a.kdprogram, l.nmprogram,
        ROUND((SUM(
            COALESCE(a.real1, 0) + COALESCE(a.real2, 0) + COALESCE(a.real3, 0) +
            COALESCE(a.real4, 0) + COALESCE(a.real5, 0) + COALESCE(a.real6, 0) +
            COALESCE(a.real7, 0) + COALESCE(a.real8, 0) + COALESCE(a.real9, 0) +
            COALESCE(a.real10, 0) + COALESCE(a.real11, 0) + COALESCE(a.real12, 0)
        ) / 12), 0) AS rata_realisasi_per_bulan
    FROM monev2026.pagu_real_detail_harian_2026 a
    LEFT JOIN dbref.t_dept_2026 b ON a.kddept = b.kddept
    LEFT JOIN dbref.t_program_2026 l ON a.kddept = l.kddept AND a.kdunit = l.kdunit AND a.kdprogram = l.kdprogram
    WHERE a.kddept = '128' AND a.kdprogram = 'DT'
    GROUP BY a.kddept, b.nmdept, a.kdprogram, l.nmprogram
),
hasil_2026 AS (
    SELECT
        '2026' AS tahun,
        k.nmdept,
        k.nmprogram,
        p.total_orang AS penerima_manfaat,
        k.rata_realisasi_per_bulan,
        ROUND((p.total_orang / NULLIF(k.rata_realisasi_per_bulan, 0)) * 100, 2) AS persentase_efektivitas
    FROM penerima_2026 p
    CROSS JOIN keuangan_2026 k
)

SELECT * FROM hasil_2025
UNION ALL
SELECT * FROM hasil_2026
ORDER BY tahun ASC
`;

interface EfektivitasRow {
  tahun: string;
  nmdept: string | null;
  nmprogram: string | null;
  penerima_manfaat: string | number;
  rata_realisasi_per_bulan: string | number;
  persentase_efektivitas: string | number;
}

export type EfektivitasYearItem = {
  tahun: string;
  nmdept: string;
  nmprogram: string;
  penerima_manfaat: number;
  rata_realisasi_per_bulan: number;
  persentase_efektivitas: number;
};

export type EfektivitasProgramData = {
  items: EfektivitasYearItem[];
};

function toNum(v: string | number | null | undefined): number {
  if (v === null || v === undefined) return 0;
  const n = Number(v);
  return isFinite(n) ? n : 0;
}

export async function fetchEfektivitasProgram(): Promise<EfektivitasProgramData> {
  const rows = (await sequelizeMonev.query(QUERY, {
    type: QueryTypes.SELECT,
  })) as EfektivitasRow[];

  const items: EfektivitasYearItem[] = rows.map((r) => ({
    tahun: String(r.tahun),
    nmdept: r.nmdept ?? "",
    nmprogram: r.nmprogram ?? "",
    penerima_manfaat: toNum(r.penerima_manfaat),
    rata_realisasi_per_bulan: toNum(r.rata_realisasi_per_bulan),
    persentase_efektivitas: toNum(r.persentase_efektivitas),
  }));

  return { items };
}
