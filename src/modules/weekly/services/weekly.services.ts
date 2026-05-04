import { QueryTypes } from "sequelize";
import sequelizeMonev from "../../../config/sequelizeMonev.js";
import type { BelanjaNegaraRawRow, BelanjaNegaraQueryParams } from "../types/weekly.types.js";

/**
 * Fetch Belanja Negara weekly rekap from database.
 *
 * All date parameters are optional; sensible defaults are applied if omitted:
 *  - tglSd2026    → last Monday (= start of "s.d. previous week" window)
 *  - tglAwal2026  → this Saturday (= start of current week window)
 *  - tglAkhir2026 → this Friday (= end of current week window)
 *  - tglYoy2025   → same end-of-week date one year ago
 *  - tglReal2025  → 31 May 2025 (full display period)
 */
export async function fetchBelanjaNegaraData(
  params: BelanjaNegaraQueryParams,
): Promise<BelanjaNegaraRawRow[]> {
  const {
    tglSd2026 = "2026-04-24",
    tglAwal2026 = "2026-04-25",
    tglAkhir2026 = "2026-04-29",
    tglYoy2025 = "2025-04-29",
    tglReal2025 = "2025-05-31",
  } = params;

  const sql = `
    WITH pagu_26 AS (
      SELECT kddept, LEFT(kdakun, 2) AS jenbel, SUM(pagu_apbn) AS total_apbn, SUM(pagu_dipa) AS total_dipa
      FROM monev2026.pagu_real_detail_harian_dipa_apbn_2026
      GROUP BY kddept, LEFT(kdakun, 2)
    ),
    real_26 AS (
      SELECT "KDDEPT" AS kddept, LEFT("KDAKUN", 2) AS jenbel,
        SUM(CASE WHEN "TGSP2D" <= :tglSd2026   THEN "RUPIAH" ELSE 0 END) AS real_sd_24,
        SUM(CASE WHEN "TGSP2D" >= :tglAwal2026 AND "TGSP2D" <= :tglAkhir2026 THEN "RUPIAH" ELSE 0 END) AS real_25_29,
        SUM(CASE WHEN "TGSP2D" <= :tglAkhir2026 THEN "RUPIAH" ELSE 0 END) AS real_sd_29
      FROM monev2026.pa_realisasi_2026
      GROUP BY "KDDEPT", LEFT("KDAKUN", 2)
    ),
    pagu_25 AS (
      SELECT kddept, LEFT(kdakun, 2) AS jenbel, SUM(pagu) AS total_pagu_25
      FROM monev2025.pagu_real_detail_harian_2025
      GROUP BY kddept, LEFT(kdakun, 2)
    ),
    real_25 AS (
      SELECT kddept, LEFT(kdakun, 2) AS jenbel,
        SUM(CASE WHEN tgsp2d >= '2025-01-01' AND tgsp2d <= :tglReal2025 THEN rupiah ELSE 0 END) AS total_real_25,
        SUM(CASE WHEN tgsp2d <= :tglYoy2025 THEN rupiah ELSE 0 END) AS real_yoy_25
      FROM monev2025.pa_realisasi_2025
      GROUP BY kddept, LEFT(kdakun, 2)
    ),
    master_key AS (
      SELECT kddept, jenbel FROM pagu_26
      UNION SELECT kddept, jenbel FROM real_26
      UNION SELECT kddept, jenbel FROM pagu_25
      UNION SELECT kddept, jenbel FROM real_25
    ),
    gabungan_dasar AS (
      SELECT
        mk.kddept, mk.jenbel,
        COALESCE(p26.total_apbn, 0)    AS total_apbn,
        COALESCE(p26.total_dipa, 0)    AS total_dipa,
        COALESCE(r26.real_sd_24, 0)    AS real_sd_24,
        COALESCE(r26.real_25_29, 0)    AS real_25_29,
        COALESCE(r26.real_sd_29, 0)    AS real_sd_29,
        COALESCE(p25.total_pagu_25, 0) AS total_pagu_25,
        COALESCE(r25.total_real_25, 0) AS total_real_25,
        COALESCE(r25.real_yoy_25, 0)   AS real_yoy_25,
        CASE
          WHEN mk.kddept != '999'                              THEN 'KL'
          WHEN mk.kddept = '999' AND mk.jenbel LIKE '5%'     THEN 'NON_KL'
          WHEN mk.kddept = '999' AND mk.jenbel NOT LIKE '5%' THEN 'TKD'
        END AS kategori
      FROM master_key mk
      LEFT JOIN pagu_26 p26 ON mk.kddept = p26.kddept AND mk.jenbel = p26.jenbel
      LEFT JOIN real_26 r26 ON mk.kddept = r26.kddept AND mk.jenbel = r26.jenbel
      LEFT JOIN pagu_25 p25 ON mk.kddept = p25.kddept AND mk.jenbel = p25.jenbel
      LEFT JOIN real_25 r25 ON mk.kddept = r25.kddept AND mk.jenbel = r25.jenbel
    ),
    rekap_hierarki AS (
      SELECT '1_BN' AS sort_id, 'BELANJA NEGARA' AS uraian,
        SUM(total_apbn) AS apbn, SUM(total_dipa) AS dipa,
        SUM(real_sd_24) AS r24, SUM(real_25_29) AS r25_29, SUM(real_sd_29) AS r29,
        SUM(total_pagu_25) AS p25, SUM(total_real_25) AS r25, SUM(real_yoy_25) AS ryoy25
      FROM gabungan_dasar
      UNION ALL
      SELECT '2_PP', 'PEMERINTAH PUSAT',
        SUM(total_apbn), SUM(total_dipa), SUM(real_sd_24), SUM(real_25_29), SUM(real_sd_29),
        SUM(total_pagu_25), SUM(total_real_25), SUM(real_yoy_25)
      FROM gabungan_dasar WHERE kategori IN ('KL', 'NON_KL')
      UNION ALL
      SELECT '3_KL_00', '  Kementerian/Lembaga',
        SUM(total_apbn), SUM(total_dipa), SUM(real_sd_24), SUM(real_25_29), SUM(real_sd_29),
        SUM(total_pagu_25), SUM(total_real_25), SUM(real_yoy_25)
      FROM gabungan_dasar WHERE kategori = 'KL'
      UNION ALL
      SELECT CONCAT('3_KL_', jenbel),
        CASE
          WHEN jenbel = '51' THEN '    51 - Pegawai'
          WHEN jenbel = '52' THEN '    52 - Barang dan Jasa'
          WHEN jenbel = '53' THEN '    53 - Modal'
          WHEN jenbel = '57' THEN '    57 - Bansos'
          ELSE CONCAT('    ', jenbel, ' - Belanja Lainnya')
        END,
        SUM(total_apbn), SUM(total_dipa), SUM(real_sd_24), SUM(real_25_29), SUM(real_sd_29),
        SUM(total_pagu_25), SUM(total_real_25), SUM(real_yoy_25)
      FROM gabungan_dasar WHERE kategori = 'KL' GROUP BY jenbel
      UNION ALL
      SELECT '4_NKL_00', '  Non Kementerian/Lembaga',
        SUM(total_apbn), SUM(total_dipa), SUM(real_sd_24), SUM(real_25_29), SUM(real_sd_29),
        SUM(total_pagu_25), SUM(total_real_25), SUM(real_yoy_25)
      FROM gabungan_dasar WHERE kategori = 'NON_KL'
      UNION ALL
      SELECT CONCAT('4_NKL_', jenbel),
        CASE
          WHEN jenbel = '51' THEN '    51 - Pegawai'
          WHEN jenbel = '52' THEN '    52 - Barang dan Jasa'
          WHEN jenbel = '54' THEN '    54 - Kewajiban Utang'
          WHEN jenbel = '55' THEN '    55 - Subsidi'
          WHEN jenbel = '56' THEN '    56 - Hibah'
          WHEN jenbel = '57' THEN '    57 - Bansos'
          WHEN jenbel = '58' THEN '    58 - Lainnya'
          WHEN jenbel = '59' THEN '    59 - Penyesuaian'
          ELSE CONCAT('    ', jenbel, ' - Belanja Lainnya')
        END,
        SUM(total_apbn), SUM(total_dipa), SUM(real_sd_24), SUM(real_25_29), SUM(real_sd_29),
        SUM(total_pagu_25), SUM(total_real_25), SUM(real_yoy_25)
      FROM gabungan_dasar WHERE kategori = 'NON_KL' GROUP BY jenbel
      UNION ALL
      SELECT '5_TKD_00', 'TRANSFER KE DAERAH',
        SUM(total_apbn), SUM(total_dipa), SUM(real_sd_24), SUM(real_25_29), SUM(real_sd_29),
        SUM(total_pagu_25), SUM(total_real_25), SUM(real_yoy_25)
      FROM gabungan_dasar WHERE kategori = 'TKD'
      UNION ALL
      SELECT CONCAT('5_TKD_', jenbel),
        CASE
          WHEN jenbel = '61' THEN '    61 - DBH'
          WHEN jenbel = '62' THEN '    62 - DAU'
          WHEN jenbel = '63' THEN '    63 - DAK Fisik'
          WHEN jenbel = '64' THEN '    64 - DID, OTSUS & DIY'
          WHEN jenbel = '65' THEN '    65 - DAK Non Fisik'
          WHEN jenbel = '66' THEN '    66 - Dana Desa'
          WHEN jenbel = '67' THEN '    67 - Hibah ke Daerah'
          ELSE CONCAT('    ', jenbel, ' - Transfer Lainnya')
        END,
        SUM(total_apbn), SUM(total_dipa), SUM(real_sd_24), SUM(real_25_29), SUM(real_sd_29),
        SUM(total_pagu_25), SUM(total_real_25), SUM(real_yoy_25)
      FROM gabungan_dasar WHERE kategori = 'TKD' GROUP BY jenbel
    )
    SELECT
      uraian,
      p25   AS "Pagu 2025",
      r25   AS "Realisasi 2025 (s.d. Mei)",
      ROUND((r25  / NULLIF(p25,  0)) * 100, 2) AS "% Capaian 2025",
      apbn  AS "APBN 2026",
      dipa  AS "DIPA 2026",
      r24   AS "Realisasi s.d. 24 Apr 2026",
      r25_29 AS "Realisasi 25-29 Apr 2026",
      r29   AS "Realisasi s.d. 29 Apr 2026",
      ROUND((r29  / NULLIF(apbn, 0)) * 100, 2) AS "% thd APBN",
      ROUND((r29  / NULLIF(dipa, 0)) * 100, 2) AS "% thd DIPA",
      (apbn - r29) AS "Sisa Pagu APBN",
      ROUND(((r29 - ryoy25) / NULLIF(ryoy25, 0)) * 100, 2) AS "Growth YoY (%)"
    FROM rekap_hierarki
    ORDER BY sort_id ASC;
  `;

  const results = await sequelizeMonev.query<BelanjaNegaraRawRow>(sql, {
    replacements: {
      tglSd2026,
      tglAwal2026,
      tglAkhir2026,
      tglYoy2025,
      tglReal2025,
    },
    type: QueryTypes.SELECT,
  });

  return results;
}

// ─────────────────────────────────────────────────────────────────────────────
// Pengeluaran Berdasarkan Akun Belanja — Pie Chart (4 jenis belanja KL)
// GET /weekly/pengeluaran-akun/pie
// ─────────────────────────────────────────────────────────────────────────────

export interface PieChartRow {
  kategori_belanja: string;
  total_realisasi: number;
  persentase: number;
}

export async function fetchPengeluaranPieChart(): Promise<PieChartRow[]> {
  const sql = `
    WITH rekap_chart AS (
      SELECT
        CASE
          WHEN LEFT("KDAKUN", 2) = '51' THEN 'Pegawai'
          WHEN LEFT("KDAKUN", 2) = '52' THEN 'Barang dan Jasa'
          WHEN LEFT("KDAKUN", 2) = '53' THEN 'Modal'
          WHEN LEFT("KDAKUN", 2) = '57' THEN 'Bansos'
        END AS kategori_belanja,
        SUM("RUPIAH") AS total_realisasi
      FROM monev2026.pa_realisasi_2026
      WHERE LEFT("KDAKUN", 2) IN ('51', '52', '53', '57')
      GROUP BY
        CASE
          WHEN LEFT("KDAKUN", 2) = '51' THEN 'Pegawai'
          WHEN LEFT("KDAKUN", 2) = '52' THEN 'Barang dan Jasa'
          WHEN LEFT("KDAKUN", 2) = '53' THEN 'Modal'
          WHEN LEFT("KDAKUN", 2) = '57' THEN 'Bansos'
        END
    )
    SELECT
      kategori_belanja,
      total_realisasi,
      ROUND((total_realisasi / NULLIF(SUM(total_realisasi) OVER (), 0)) * 100, 1) AS persentase
    FROM rekap_chart
    ORDER BY total_realisasi DESC;
  `;
  const results = await sequelizeMonev.query<PieChartRow>(sql, {
    type: QueryTypes.SELECT,
  });
  return results;
}

// ─────────────────────────────────────────────────────────────────────────────
// Pengeluaran Berdasarkan Akun Belanja — Tabel BKPK Top-10
// GET /weekly/pengeluaran-akun/tabel?tglAwal=YYYY-MM-DD&tglAkhir=YYYY-MM-DD
// ─────────────────────────────────────────────────────────────────────────────

export interface BkpkTabelRow {
  No: string;
  "Akun Belanja (BKPK)": string;
  "APBN 2026": number;
  "Realisasi 25 - 29 Apr 2026": number;
  "Realisasi s.d. 29 Apr 2026": number;
  "% thd APBN": number;
}

export async function fetchPengeluaranBkpkTabel(
  tglAwal = "2026-04-25",
  tglAkhir = "2026-04-29",
): Promise<BkpkTabelRow[]> {
  const sql = `
    WITH pagu_4digit AS (
      SELECT LEFT(kdakun, 4) AS akun_4, SUM(pagu_apbn) AS total_apbn
      FROM monev2026.pagu_real_detail_harian_dipa_apbn_2026
      WHERE kdakun LIKE '5%'
      GROUP BY LEFT(kdakun, 4)
    ),
    real_4digit AS (
      SELECT
        LEFT("KDAKUN", 4) AS akun_4,
        SUM(CASE WHEN "TGSP2D" >= :tglAwal AND "TGSP2D" <= :tglAkhir THEN "RUPIAH" ELSE 0 END) AS real_25_29,
        SUM(CASE WHEN "TGSP2D" <= :tglAkhir THEN "RUPIAH" ELSE 0 END) AS real_sd_29
      FROM monev2026.pa_realisasi_2026
      WHERE "KDAKUN" LIKE '5%'
      GROUP BY LEFT("KDAKUN", 4)
    ),
    master_akun AS (
      SELECT akun_4 FROM pagu_4digit
      UNION
      SELECT akun_4 FROM real_4digit
    ),
    gabungan_dasar AS (
      SELECT
        m.akun_4,
        COALESCE(p.total_apbn, 0) AS apbn,
        COALESCE(r.real_25_29, 0) AS real_25_29,
        COALESCE(r.real_sd_29, 0) AS real_sd_29
      FROM master_akun m
      LEFT JOIN pagu_4digit  p ON m.akun_4 = p.akun_4
      LEFT JOIN real_4digit  r ON m.akun_4 = r.akun_4
    ),
    ranked_akun AS (
      SELECT
        g.akun_4,
        COALESCE(a.nmbkpk, 'Akun Belanja Lainnya') AS nmbkpk,
        g.apbn, g.real_25_29, g.real_sd_29,
        ROW_NUMBER() OVER (ORDER BY g.real_25_29 DESC, g.real_sd_29 DESC) AS ranking
      FROM gabungan_dasar g
      LEFT JOIN dbref.t_bkpk_2026 a ON g.akun_4 = a.kdbkpk
    ),
    rekap_hierarki AS (
      SELECT ranking AS id_sort, CAST(ranking AS VARCHAR) AS no_baris,
        CONCAT(akun_4, ' - ', nmbkpk) AS uraian,
        apbn, real_25_29, real_sd_29
      FROM ranked_akun WHERE ranking <= 10
      UNION ALL
      SELECT 11, '', '    Total 10 BKPK Realisasi Terbesar',
        SUM(apbn), SUM(real_25_29), SUM(real_sd_29)
      FROM ranked_akun WHERE ranking <= 10
      UNION ALL
      SELECT 12, '',
        CONCAT('    ', COUNT(*), ' Akun BKPK Lainnya'),
        SUM(apbn), SUM(real_25_29), SUM(real_sd_29)
      FROM ranked_akun WHERE ranking > 10
      HAVING COUNT(*) > 0
      UNION ALL
      SELECT 13, '', '    Total Seluruhnya',
        SUM(apbn), SUM(real_25_29), SUM(real_sd_29)
      FROM ranked_akun
    )
    SELECT
      no_baris        AS "No",
      uraian          AS "Akun Belanja (BKPK)",
      ROUND((apbn      / 1000000000000.0), 1) AS "APBN 2026",
      ROUND((real_25_29 / 1000000000000.0), 1) AS "Realisasi 25 - 29 Apr 2026",
      ROUND((real_sd_29 / 1000000000000.0), 1) AS "Realisasi s.d. 29 Apr 2026",
      COALESCE(ROUND((real_sd_29 / NULLIF(apbn, 0)) * 100, 1), 0) AS "% thd APBN"
    FROM rekap_hierarki
    ORDER BY id_sort ASC;
  `;
  const results = await sequelizeMonev.query<BkpkTabelRow>(sql, {
    replacements: { tglAwal, tglAkhir },
    type: QueryTypes.SELECT,
  });
  return results;
}
