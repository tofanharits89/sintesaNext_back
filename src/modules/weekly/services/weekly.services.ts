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

  // Pre-calculate max dates to use in WHERE clauses for performance
  // This ensures we don't scan rows past the needed cutoff
  const maxDate26 = tglAkhir2026;
  const maxDate25 = tglReal2025 > tglYoy2025 ? tglReal2025 : tglYoy2025;

  const sql = `
    WITH pagu_26 AS (
      SELECT kddept, LEFT(kdakun, 2) AS jenbel, 
        SUM(CASE WHEN kddept = '999' THEN pagu_dipa ELSE pagu_apbn END) AS total_apbn, 
        SUM(pagu_dipa) AS total_dipa
      FROM monev2026.pagu_real_detail_harian_dipa_apbn_2026
      GROUP BY kddept, LEFT(kdakun, 2)
    ),
    real_26 AS (
      SELECT kddept, jenbel,
        SUM(CASE WHEN tgsp2d <= :tglSd2026   THEN total_rupiah ELSE 0 END) AS real_sd_24,
        SUM(CASE WHEN tgsp2d >= :tglAwal2026 AND tgsp2d <= :tglAkhir2026 THEN total_rupiah ELSE 0 END) AS real_25_29,
        SUM(CASE WHEN tgsp2d <= :tglAkhir2026 THEN total_rupiah ELSE 0 END) AS real_sd_29
      FROM monev2026.agregat_realisasi_harian_2026
      WHERE tgsp2d <= :maxDate26
      GROUP BY kddept, jenbel
    ),
    pagu_25 AS (
      SELECT kddept, LEFT(kdakun, 2) AS jenbel, 
        SUM(CASE WHEN kddept = '999' THEN pagu_dipa ELSE pagu_apbn END) AS total_pagu_25
      FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025
      GROUP BY kddept, LEFT(kdakun, 2)
    ),
    real_25 AS (
      SELECT kddept, jenbel,
        SUM(CASE WHEN tgsp2d >= '2025-01-01' AND tgsp2d <= :tglReal2025 THEN total_rupiah ELSE 0 END) AS total_real_25,
        SUM(CASE WHEN tgsp2d <= :tglYoy2025 THEN total_rupiah ELSE 0 END) AS real_yoy_25
      FROM monev2025.agregat_realisasi_harian_2025
      WHERE tgsp2d <= :maxDate25
      GROUP BY kddept, jenbel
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
          WHEN mk.kddept = '999' AND mk.jenbel LIKE '6%'     THEN 'TKD'
        END AS kategori
      FROM master_key mk
      LEFT JOIN pagu_26 p26 ON mk.kddept = p26.kddept AND mk.jenbel = p26.jenbel
      LEFT JOIN real_26 r26 ON mk.kddept = r26.kddept AND mk.jenbel = r26.jenbel
      LEFT JOIN pagu_25 p25 ON mk.kddept = p25.kddept AND mk.jenbel = p25.jenbel
      LEFT JOIN real_25 r25 ON mk.kddept = r25.kddept AND mk.jenbel = r25.jenbel
    )
    SELECT * FROM gabungan_dasar WHERE kategori IS NOT NULL;
  `;

  interface GabunganDasarRow {
    kddept: string;
    jenbel: string;
    total_apbn: string | number;
    total_dipa: string | number;
    real_sd_24: string | number;
    real_25_29: string | number;
    real_sd_29: string | number;
    total_pagu_25: string | number;
    total_real_25: string | number;
    real_yoy_25: string | number;
    kategori: 'KL' | 'NON_KL' | 'TKD';
  }

  const results = await sequelizeMonev.query<GabunganDasarRow>(sql, {
    replacements: {
      tglSd2026,
      tglAwal2026,
      tglAkhir2026,
      tglYoy2025,
      tglReal2025,
      maxDate26,
      maxDate25,
    },
    type: QueryTypes.SELECT,
  });

  const createRow = (sort_id: string, uraian: string) => ({
    sort_id,
    uraian,
    p25: 0, r25: 0, apbn: 0, dipa: 0, r24: 0, r25_29: 0, r29: 0, ryoy25: 0
  });

  const aggregate = (row: ReturnType<typeof createRow>, data: GabunganDasarRow) => {
    row.p25 += Number(data.total_pagu_25) || 0;
    row.r25 += Number(data.total_real_25) || 0;
    row.apbn += Number(data.total_apbn) || 0;
    row.dipa += Number(data.total_dipa) || 0;
    row.r24 += Number(data.real_sd_24) || 0;
    row.r25_29 += Number(data.real_25_29) || 0;
    row.r29 += Number(data.real_sd_29) || 0;
    row.ryoy25 += Number(data.real_yoy_25) || 0;
  };

  const bn = createRow('1_BN', 'BELANJA NEGARA');
  const pp = createRow('2_PP', 'PEMERINTAH PUSAT');
  const kl = createRow('3_KL_00', '  Kementerian/Lembaga');
  const kl_jenbel: Record<string, ReturnType<typeof createRow>> = {};
  const nkl = createRow('4_NKL_00', '  Non Kementerian/Lembaga');
  const nkl_jenbel: Record<string, ReturnType<typeof createRow>> = {};
  const tkd = createRow('5_TKD_00', 'TRANSFER KE DAERAH');
  const tkd_jenbel: Record<string, ReturnType<typeof createRow>> = {};

  const getKlLabel = (jenbel: string) => {
    if (jenbel === '51') return '    51 - Pegawai';
    if (jenbel === '52') return '    52 - Barang dan Jasa';
    if (jenbel === '53') return '    53 - Modal';
    if (jenbel === '57') return '    57 - Bansos';
    return `    ${jenbel} - Belanja Lainnya`;
  };

  const getNklLabel = (jenbel: string) => {
    if (jenbel === '51') return '    51 - Pegawai';
    if (jenbel === '52') return '    52 - Barang dan Jasa';
    if (jenbel === '54') return '    54 - Kewajiban Utang';
    if (jenbel === '55') return '    55 - Subsidi';
    if (jenbel === '56') return '    56 - Hibah';
    if (jenbel === '57') return '    57 - Bansos';
    if (jenbel === '58') return '    58 - Lainnya';
    if (jenbel === '59') return '    59 - Penyesuaian';
    return `    ${jenbel} - Belanja Lainnya`;
  };

  const getTkdLabel = (jenbel: string) => {
    if (jenbel === '61') return '    61 - DBH';
    if (jenbel === '62') return '    62 - DAU';
    if (jenbel === '63') return '    63 - DAK Fisik';
    if (jenbel === '64') return '    64 - DID, OTSUS & DIY';
    if (jenbel === '65') return '    65 - DAK Non Fisik';
    if (jenbel === '66') return '    66 - Dana Desa';
    if (jenbel === '67') return '    67 - Hibah ke Daerah';
    return `    ${jenbel} - Transfer Lainnya`;
  };

  for (const row of results) {
    if (!row.kategori) continue;
    aggregate(bn, row);

    if (row.kategori === 'KL' || row.kategori === 'NON_KL') {
      aggregate(pp, row);
    }

    if (row.kategori === 'KL') {
      aggregate(kl, row);
      if (!kl_jenbel[row.jenbel]) kl_jenbel[row.jenbel] = createRow(`3_KL_${row.jenbel}`, getKlLabel(row.jenbel));
      aggregate(kl_jenbel[row.jenbel], row);
    }

    if (row.kategori === 'NON_KL') {
      aggregate(nkl, row);
      if (!nkl_jenbel[row.jenbel]) nkl_jenbel[row.jenbel] = createRow(`4_NKL_${row.jenbel}`, getNklLabel(row.jenbel));
      aggregate(nkl_jenbel[row.jenbel], row);
    }

    if (row.kategori === 'TKD') {
      aggregate(tkd, row);
      if (!tkd_jenbel[row.jenbel]) tkd_jenbel[row.jenbel] = createRow(`5_TKD_${row.jenbel}`, getTkdLabel(row.jenbel));
      aggregate(tkd_jenbel[row.jenbel], row);
    }
  }

  const combined = [
    bn,
    pp,
    kl,
    ...Object.values(kl_jenbel),
    nkl,
    ...Object.values(nkl_jenbel),
    tkd,
    ...Object.values(tkd_jenbel)
  ];

  combined.sort((a, b) => a.sort_id.localeCompare(b.sort_id));

  return combined.map(r => ({
    uraian: r.uraian,
    "Pagu 2025": r.p25,
    real_sd_prev_year: r.r25,
    "% Capaian 2025": r.p25 ? Number(((r.r25 / r.p25) * 100).toFixed(2)) : null,
    "APBN 2026": r.apbn,
    "DIPA 2026": r.dipa,
    real_sd_prev: r.r24,
    real_weekly: r.r25_29,
    real_sd_curr: r.r29,
    "% thd APBN": r.apbn ? Number(((r.r29 / r.apbn) * 100).toFixed(2)) : null,
    "% thd DIPA": r.dipa ? Number(((r.r29 / r.dipa) * 100).toFixed(2)) : null,
    "Sisa Pagu APBN": r.apbn - r.r29,
    "Growth YoY (%)": r.ryoy25 ? Number((((r.r29 - r.ryoy25) / r.ryoy25) * 100).toFixed(2)) : null
  } as any));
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

export async function fetchPengeluaranPieChart(tglAkhir?: string): Promise<PieChartRow[]> {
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
        AND "KDDEPT" != '999'
        ${tglAkhir ? 'AND "TGSP2D" <= :tglAkhir' : ""}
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
    replacements: { tglAkhir },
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
        AND kddept != '999'
      GROUP BY LEFT(kdakun, 4)
    ),
    real_4digit AS (
      SELECT
        LEFT("KDAKUN", 4) AS akun_4,
        SUM(CASE WHEN "TGSP2D" >= :tglAwal AND "TGSP2D" <= :tglAkhir THEN "RUPIAH" ELSE 0 END) AS real_25_29,
        SUM(CASE WHEN "TGSP2D" <= :tglAkhir THEN "RUPIAH" ELSE 0 END) AS real_sd_29
      FROM monev2026.pa_realisasi_2026
      WHERE "KDAKUN" LIKE '5%'
        AND "KDDEPT" != '999'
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
      no_baris                                                          AS "No",
      uraian                                                            AS "Akun Belanja (BKPK)",
      ROUND((apbn       / 1000000000000.0), 1)                         AS "APBN 2026",
      ROUND((real_25_29 / 1000000000000.0), 1)                         AS "Realisasi 25 - 29 Apr 2026",
      ROUND((real_sd_29 / 1000000000000.0), 1)                         AS "Realisasi s.d. 29 Apr 2026",
      COALESCE(ROUND((real_sd_29 / NULLIF(apbn, 0)) * 100, 1), 0)      AS "% thd APBN"
    FROM rekap_hierarki
    ORDER BY id_sort ASC;
  `;
  const results = await sequelizeMonev.query<BkpkTabelRow>(sql, {
    replacements: { tglAwal, tglAkhir },
    type: QueryTypes.SELECT,
  });
  return results;
}

// ─────────────────────────────────────────────────────────────────────────────
// Pengeluaran Berdasarkan Fungsi — Pie Chart
// GET /weekly/pengeluaran-fungsi/pie
// ─────────────────────────────────────────────────────────────────────────────

export interface FungsiPieRow {
  nama_fungsi: string;
  total_pagu: number;
  persentase: number;
}

export async function fetchPengeluaranFungsiPie(): Promise<FungsiPieRow[]> {
  const sql = `
    WITH rekap_fungsi AS (
      SELECT 
        CASE LEFT(TRIM(kdfungsi), 2)
          WHEN '01' THEN 'PELAYANAN UMUM'
          WHEN '02' THEN 'PERTAHANAN'
          WHEN '03' THEN 'KETERTIBAN DAN KEAMANAN'
          WHEN '04' THEN 'EKONOMI'
          WHEN '05' THEN 'PERLINDUNGAN LINGKUNGAN HIDUP'
          WHEN '06' THEN 'PERUMAHAN DAN FASILITAS UMUM'
          WHEN '07' THEN 'KESEHATAN'
          WHEN '08' THEN 'PARIWISATA'
          WHEN '09' THEN 'AGAMA'
          WHEN '10' THEN 'PENDIDIKAN'
          WHEN '11' THEN 'PERLINDUNGAN SOSIAL'
          ELSE 'FUNGSI LAINNYA'
        END AS nama_fungsi,
        SUM(pagu) AS total_pagu
      FROM monev2026.pagu_real_detail_harian_2026
      WHERE pagu > 0
      GROUP BY LEFT(TRIM(kdfungsi), 2)
    )
    SELECT 
      nama_fungsi,
      total_pagu,
      COALESCE(ROUND((total_pagu / NULLIF(SUM(total_pagu) OVER (), 0)) * 100, 2), 0) AS persentase
    FROM rekap_fungsi
    ORDER BY total_pagu DESC;
  `;
  const results = await sequelizeMonev.query<FungsiPieRow>(sql, {
    type: QueryTypes.SELECT,
  });
  return results;
}

// ─────────────────────────────────────────────────────────────────────────────
// Pengeluaran Berdasarkan Fungsi — Tabel
// GET /weekly/pengeluaran-fungsi/tabel
// ─────────────────────────────────────────────────────────────────────────────

export interface FungsiTabelRow {
  NO: string;
  FUNGSI: string;
  PAGU: number;
  REALISASI: number;
  BLOKIR: number;
  "%": number;
}

export async function fetchPengeluaranFungsiTabel(tglAkhir = "2026-04-29"): Promise<FungsiTabelRow[]> {
  const sql = `
    WITH pagu_blokir_dasar AS (
      SELECT 
        LEFT(TRIM(kdfungsi), 2) AS kd_fungsi,
        SUM(pagu) AS total_pagu,
        SUM(blokir) AS total_blokir
      FROM monev2026.pagu_real_detail_harian_2026
      GROUP BY LEFT(TRIM(kdfungsi), 2)
    ),
    mapping_fungsi AS (
      SELECT DISTINCT kdsatker, kdprogram, kdgiat, kdfungsi
      FROM monev2026.pagu_real_detail_harian_2026
      WHERE kdfungsi IS NOT NULL
    ),
    real_dasar AS (
      SELECT 
        LEFT(TRIM(m.kdfungsi), 2) AS kd_fungsi,
        SUM(r."RUPIAH") AS total_realisasi
      FROM monev2026.pa_realisasi_2026 r
      LEFT JOIN mapping_fungsi m 
        ON r."KDSATKER" = m.kdsatker 
        AND r."KDPROGRAM" = m.kdprogram 
        AND r."KDGIAT" = m.kdgiat
      WHERE r."TGSP2D" <= :tglAkhir
      GROUP BY LEFT(TRIM(m.kdfungsi), 2)
    ),
    gabungan_dasar AS (
      SELECT 
        COALESCE(p.kd_fungsi, r.kd_fungsi) AS kd_fungsi,
        COALESCE(p.total_pagu, 0) AS total_pagu,
        COALESCE(p.total_blokir, 0) AS total_blokir,
        COALESCE(r.total_realisasi, 0) AS total_realisasi
      FROM pagu_blokir_dasar p
      FULL OUTER JOIN real_dasar r ON p.kd_fungsi = r.kd_fungsi
    ),
    ranked_fungsi AS (
      SELECT 
        kd_fungsi,
        CASE kd_fungsi
          WHEN '01' THEN 'PELAYANAN UMUM'
          WHEN '02' THEN 'PERTAHANAN'
          WHEN '03' THEN 'KETERTIBAN DAN KEAMANAN'
          WHEN '04' THEN 'EKONOMI'
          WHEN '05' THEN 'PERLINDUNGAN LINGKUNGAN HIDUP'
          WHEN '06' THEN 'PERUMAHAN DAN FASILITAS UMUM'
          WHEN '07' THEN 'KESEHATAN'
          WHEN '08' THEN 'PARIWISATA'
          WHEN '09' THEN 'AGAMA'
          WHEN '10' THEN 'PENDIDIKAN'
          WHEN '11' THEN 'PERLINDUNGAN SOSIAL'
          ELSE 'FUNGSI LAINNYA'
        END AS nama_fungsi,
        total_pagu,
        total_realisasi,
        total_blokir,
        ROW_NUMBER() OVER (ORDER BY total_pagu DESC) AS ranking
      FROM gabungan_dasar
      WHERE kd_fungsi IS NOT NULL
    ),
    rekap_hierarki AS (
      SELECT 
        ranking AS id_sort,
        CAST(ranking AS VARCHAR) AS no_baris,
        nama_fungsi AS uraian,
        total_pagu,
        total_realisasi,
        total_blokir
      FROM ranked_fungsi
      UNION ALL
      SELECT 
        99 AS id_sort,
        '' AS no_baris,
        'TOTAL' AS uraian,
        SUM(total_pagu),
        SUM(total_realisasi),
        SUM(total_blokir)
      FROM ranked_fungsi
    )
    SELECT 
      no_baris AS "NO",
      uraian AS "FUNGSI",
      ROUND((total_pagu / 1000000000.0), 2) AS "PAGU",
      ROUND((total_realisasi / 1000000000.0), 2) AS "REALISASI",
      ROUND((total_blokir / 1000000000.0), 2) AS "BLOKIR",
      COALESCE(ROUND((total_realisasi / NULLIF(total_pagu, 0)) * 100, 2), 0) AS "%"
    FROM rekap_hierarki
    ORDER BY id_sort ASC;
  `;
  const results = await sequelizeMonev.query<FungsiTabelRow>(sql, {
    replacements: { tglAkhir },
    type: QueryTypes.SELECT,
  });
  return results;
}

// ─────────────────────────────────────────────────────────────────────────────
// Belanja K/L: Realisasi 15 K/L dengan Pagu APBN Terbesar
// GET /weekly/realisasi-kl
// ─────────────────────────────────────────────────────────────────────────────

export interface RealisasiKlRow {
  "BAGIAN ANGGARAN": string;
  "Real s.d. 29 Apr 2025": number;
  "% thd APBN 2025": number;
  APBN: number;
  DIPA: number;
  "REAL s.d. 24 April 2026": number;
  "25 - 29 Apr 2026": number;
  "REAL s.d. 29 Apr 2026": number;
  "% thd APBN": number;
  "% thd DIPA": number;
  "Sisa Pagu APBN": number;
  "Sisa Pagu DIPA": number;
  "Growth YoY": number;
}

export async function fetchRealisasiKl(params: {
  tglSd26?: string;
  tglAwal26?: string;
  tglAkhir26?: string;
  tglAkhir25?: string;
}): Promise<RealisasiKlRow[]> {
  const {
    tglSd26 = "2026-04-24",
    tglAwal26 = "2026-04-25",
    tglAkhir26 = "2026-04-29",
    tglAkhir25 = "2025-04-29",
  } = params;

  const sql = `
    WITH pagu_26 AS (
        SELECT kddept, SUM(pagu_apbn) AS apbn_26, SUM(pagu_dipa) AS dipa_26
        FROM monev2026.pagu_real_detail_harian_dipa_apbn_2026
        WHERE kddept != '999'
        GROUP BY kddept
    ),
    real_26 AS (
        SELECT "KDDEPT" AS kddept, 
            SUM(CASE WHEN "TGSP2D" <= :tglSd26 THEN "RUPIAH" ELSE 0 END) AS r26_sd24,
            SUM(CASE WHEN "TGSP2D" >= :tglAwal26 AND "TGSP2D" <= :tglAkhir26 THEN "RUPIAH" ELSE 0 END) AS r26_25_29,
            SUM(CASE WHEN "TGSP2D" <= :tglAkhir26 THEN "RUPIAH" ELSE 0 END) AS r26_sd29
        FROM monev2026.pa_realisasi_2026
        WHERE "KDDEPT" != '999'
        GROUP BY "KDDEPT"
    ),
    pagu_25 AS (
        SELECT kddept, SUM(pagu) AS pagu_25
        FROM monev2025.pagu_real_detail_harian_2025
        WHERE kddept != '999'
        GROUP BY kddept
    ),
    real_25 AS (
        SELECT kddept,
            SUM(CASE WHEN tgsp2d <= :tglAkhir25 THEN rupiah ELSE 0 END) AS r25_yoy
        FROM monev2025.pa_realisasi_2025
        WHERE kddept != '999'
        GROUP BY kddept
    ),
    master_dept AS (
        SELECT kddept FROM pagu_26
        UNION SELECT kddept FROM real_26
        UNION SELECT kddept FROM pagu_25
        UNION SELECT kddept FROM real_25
    ),
    gabungan_dasar AS (
        SELECT
            m.kddept,
            COALESCE(p26.apbn_26, 0) AS apbn_26,
            COALESCE(p26.dipa_26, 0) AS dipa_26,
            COALESCE(r26.r26_sd24, 0) AS r26_sd24,
            COALESCE(r26.r26_25_29, 0) AS r26_25_29,
            COALESCE(r26.r26_sd29, 0) AS r26_sd29,
            COALESCE(p25.pagu_25, 0) AS pagu_25,
            COALESCE(r25.r25_yoy, 0) AS r25_yoy
        FROM master_dept m
        LEFT JOIN pagu_26 p26 ON m.kddept = p26.kddept
        LEFT JOIN real_26 r26 ON m.kddept = r26.kddept
        LEFT JOIN pagu_25 p25 ON m.kddept = p25.kddept
        LEFT JOIN real_25 r25 ON m.kddept = r25.kddept
    ),
    ranked_dept AS (
        SELECT
            g.kddept,
            COALESCE(d.nmdept, 'Kementerian/Lembaga Lainnya') AS nmdept,
            g.apbn_26, g.dipa_26, g.r26_sd24, g.r26_25_29, g.r26_sd29,
            g.pagu_25, g.r25_yoy,
            ROW_NUMBER() OVER (ORDER BY g.dipa_26 DESC) AS ranking
        FROM gabungan_dasar g
        LEFT JOIN dbref.t_dept_2026 d ON g.kddept = d.kddept
    ),
    rekap_struktur AS (
        SELECT
            ranking AS id_sort,
            CONCAT(kddept, ' - ', nmdept) AS uraian,
            apbn_26, dipa_26, r26_sd24, r26_25_29, r26_sd29, pagu_25, r25_yoy
        FROM ranked_dept
        WHERE ranking <= 15
        
        UNION ALL
        SELECT
            16 AS id_sort,
            '15 K/L Terbesar' AS uraian,
            SUM(apbn_26), SUM(dipa_26), SUM(r26_sd24), SUM(r26_25_29), SUM(r26_sd29), SUM(pagu_25), SUM(r25_yoy)
        FROM ranked_dept
        WHERE ranking <= 15
        
        UNION ALL
        SELECT
            17 AS id_sort,
            CONCAT(COUNT(*), ' K/L Lainnya') AS uraian,
            SUM(apbn_26), SUM(dipa_26), SUM(r26_sd24), SUM(r26_25_29), SUM(r26_sd29), SUM(pagu_25), SUM(r25_yoy)
        FROM ranked_dept
        WHERE ranking > 15
        HAVING COUNT(*) > 0
        
        UNION ALL
        SELECT
            18 AS id_sort,
            'Jumlah Total' AS uraian,
            SUM(apbn_26), SUM(dipa_26), SUM(r26_sd24), SUM(r26_25_29), SUM(r26_sd29), SUM(pagu_25), SUM(r25_yoy)
        FROM ranked_dept
    )
    SELECT
        uraian AS "BAGIAN ANGGARAN",
        ROUND((r25_yoy / 1000000000000.0), 1) AS "real_sd_prev_year",
        COALESCE(ROUND((r25_yoy / NULLIF(pagu_25, 0)) * 100, 1), 0) AS "% thd APBN 2025",
        ROUND((apbn_26 / 1000000000000.0), 1) AS "APBN",
        ROUND((dipa_26 / 1000000000000.0), 1) AS "DIPA",
        ROUND((r26_sd24 / 1000000000000.0), 1) AS "real_sd_prev",
        ROUND((r26_25_29 / 1000000000000.0), 1) AS "real_weekly",
        ROUND((r26_sd29 / 1000000000000.0), 1) AS "real_sd_curr",
        COALESCE(ROUND((r26_sd29 / NULLIF(apbn_26, 0)) * 100, 1), 0) AS "% thd APBN",
        COALESCE(ROUND((r26_sd29 / NULLIF(dipa_26, 0)) * 100, 1), 0) AS "% thd DIPA",
        ROUND(((apbn_26 - r26_sd29) / 1000000000000.0), 1) AS "Sisa Pagu APBN",
        ROUND(((dipa_26 - r26_sd29) / 1000000000000.0), 1) AS "Sisa Pagu DIPA",
        COALESCE(ROUND(((r26_sd29 - r25_yoy) / NULLIF(r25_yoy, 0)) * 100, 1), 0) AS "Growth YoY"
    FROM rekap_struktur
    ORDER BY id_sort ASC;
  `;

  const results = await sequelizeMonev.query<RealisasiKlRow>(sql, {
    replacements: { tglSd26, tglAwal26, tglAkhir26, tglAkhir25 },
    type: QueryTypes.SELECT,
  });
  return results;
}

// ─────────────────────────────────────────────────────────────────────────────
// Resume TKD: Header
// GET /weekly/resume-tkd/header
// ─────────────────────────────────────────────────────────────────────────────

export interface ResumeTkdHeaderRow {
  uraian: string;
  "Penyaluran (Rp Triliun)": number;
  "% dari Pagu": number;
  "Growth YoY (%)": number;
}

export async function fetchResumeTkdHeader(params: {
  tglSd26?: string;
  tglAkhir25?: string;
}): Promise<ResumeTkdHeaderRow[]> {
  const {
    tglSd26 = "2026-04-24",
    tglAkhir25 = "2025-04-24",
  } = params;

  const sql = `
    WITH pagu_tkd AS (
        SELECT SUM(pagu) AS total_pagu
        FROM monev2026.pagu_real_detail_harian_2026
        WHERE kdakun LIKE '6%' OR kdakun LIKE '7%'
    ),
    real_tkd_2026 AS (
        SELECT SUM("RUPIAH") AS real_26
        FROM monev2026.pa_realisasi_2026
        WHERE ("KDAKUN" LIKE '6%' OR "KDAKUN" LIKE '7%')
          AND "TGSP2D" <= :tglSd26
    ),
    real_tkd_2025 AS (
        SELECT SUM(rupiah) AS real_25
        FROM monev2025.pa_realisasi_2025
        WHERE (kdakun LIKE '6%' OR kdakun LIKE '7%')
          AND tgsp2d <= :tglAkhir25
    )
    SELECT 
        'Total Penyaluran TKD' AS uraian,
        ROUND((COALESCE(r26.real_26, 0) / 1000000000000.0), 2) AS "Penyaluran (Rp Triliun)",
        COALESCE(ROUND((r26.real_26 / NULLIF(p.total_pagu, 0)) * 100, 2), 0) AS "% dari Pagu",
        COALESCE(ROUND(((r26.real_26 - r25.real_25) / NULLIF(r25.real_25, 0)) * 100, 2), 0) AS "Growth YoY (%)",
        ROUND((COALESCE(p.total_pagu, 0) / 1000000000000.0), 2) AS "Pagu (Rp Triliun)"
    FROM pagu_tkd p
    CROSS JOIN real_tkd_2026 r26
    CROSS JOIN real_tkd_2025 r25;
  `;

  const results = await sequelizeMonev.query<ResumeTkdHeaderRow>(sql, {
    replacements: { tglSd26, tglAkhir25 },
    type: QueryTypes.SELECT,
  });
  return results;
}

// ─────────────────────────────────────────────────────────────────────────────
// Resume TKD: Body
// GET /weekly/resume-tkd/body
// ─────────────────────────────────────────────────────────────────────────────

export interface ResumeTkdBodyRow {
  "JENIS TKD": string;
  "2026 (Rp Triliun)": number;
  "2025 (Rp Triliun)": number;
  "GROWTH YoY (%)": number;
}

export async function fetchResumeTkdBody(params: {
  tglAkhir26?: string;
  tglAkhir25Body?: string;
}): Promise<ResumeTkdBodyRow[]> {
  const {
    tglAkhir26 = "2026-04-29",
    tglAkhir25Body = "2025-04-29",
  } = params;

  const sql = `
    WITH master_tkd AS (
        SELECT 1 AS id_sort, 'DAU' AS jenis_tkd UNION ALL
        SELECT 2, 'DBH' UNION ALL
        SELECT 3, 'DAK Fisik' UNION ALL
        SELECT 4, 'Dana Desa' UNION ALL
        SELECT 5, 'Infis' UNION ALL
        SELECT 6, 'Otsus' UNION ALL
        SELECT 7, 'Dais' UNION ALL
        SELECT 8, 'Hibah' UNION ALL
        SELECT 9, 'DAK Nonfisik'
    ),
    real_26 AS (
        SELECT
            CASE
                WHEN LEFT("KDAKUN", 2) = '62' THEN 'DAU'
                WHEN LEFT("KDAKUN", 2) = '61' THEN 'DBH'
                WHEN LEFT("KDAKUN", 2) = '63' THEN 'DAK Fisik'
                WHEN LEFT("KDAKUN", 2) = '66' THEN 'Dana Desa'
                WHEN LEFT("KDAKUN", 3) = '643' THEN 'Infis'
                WHEN LEFT("KDAKUN", 3) = '641' THEN 'Otsus'
                WHEN LEFT("KDAKUN", 3) = '642' THEN 'Dais'
                WHEN LEFT("KDAKUN", 2) = '67' THEN 'Hibah'
                WHEN LEFT("KDAKUN", 2) = '65' THEN 'DAK Nonfisik'
            END AS jenis_tkd,
            SUM("RUPIAH") AS real_26
        FROM monev2026.pa_realisasi_2026
        WHERE "TGSP2D" <= :tglAkhir26 
          AND LEFT("KDAKUN", 1) IN ('6', '7')
        GROUP BY 1
    ),
    real_25 AS (
        SELECT
            CASE
                WHEN LEFT(kdakun, 2) = '62' THEN 'DAU'
                WHEN LEFT(kdakun, 2) = '61' THEN 'DBH'
                WHEN LEFT(kdakun, 2) = '63' THEN 'DAK Fisik'
                WHEN LEFT(kdakun, 2) = '66' THEN 'Dana Desa'
                WHEN LEFT(kdakun, 3) = '643' THEN 'Infis'
                WHEN LEFT(kdakun, 3) = '641' THEN 'Otsus'
                WHEN LEFT(kdakun, 3) = '642' THEN 'Dais'
                WHEN LEFT(kdakun, 2) = '67' THEN 'Hibah'
                WHEN LEFT(kdakun, 2) = '65' THEN 'DAK Nonfisik'
            END AS jenis_tkd,
            SUM(rupiah) AS real_25
        FROM monev2025.pa_realisasi_2025
        WHERE tgsp2d <= :tglAkhir25Body 
          AND LEFT(kdakun, 1) IN ('6', '7')
        GROUP BY 1
    )
    SELECT
        m.jenis_tkd AS "JENIS TKD",
        ROUND((COALESCE(r26.real_26, 0) / 1000000000000.0), 2) AS "2026 (Rp Triliun)",
        ROUND((COALESCE(r25.real_25, 0) / 1000000000000.0), 2) AS "2025 (Rp Triliun)",
        COALESCE(ROUND(((r26.real_26 - r25.real_25) / NULLIF(r25.real_25, 0)) * 100, 2), 0) AS "GROWTH YoY (%)"
    FROM master_tkd m
    LEFT JOIN real_26 r26 ON m.jenis_tkd = r26.jenis_tkd
    LEFT JOIN real_25 r25 ON m.jenis_tkd = r25.jenis_tkd
    ORDER BY m.id_sort ASC;
  `;

  const results = await sequelizeMonev.query<ResumeTkdBodyRow>(sql, {
    replacements: { tglAkhir26, tglAkhir25Body },
    type: QueryTypes.SELECT,
  });
  return results;
}

// ─────────────────────────────────────────────────────────────────────────────
// Progres MBG
// GET /weekly/progres-mbg
// ─────────────────────────────────────────────────────────────────────────────

export async function fetchProgresMbg(params: {
  tglAwal?: string;
  tglAkhir?: string;
}) {
  const {
    tglAwal = "2026-04-25",
    tglAkhir = "2026-04-29",
  } = params;

  const awal = new Date(tglAwal);
  awal.setDate(awal.getDate() - 1);
  const tglSdPrev = awal.toISOString().split('T')[0];

  const sqlTabel1 = `
WITH pagu_prog AS (
    SELECT 
        TRIM(kdprogram) AS kdprogram,
        SUM(pagu) AS total_pagu
    FROM monev2026.pagu_real_detail_harian_2026
    WHERE kddept = '128'
    GROUP BY TRIM(kdprogram)
),
real_prog AS (
    SELECT 
        TRIM("KDPROGRAM") AS kdprogram,
        SUM(CASE WHEN "TGSP2D" <= :tglSdPrev THEN "RUPIAH" ELSE 0 END) AS real_w1,
        SUM(CASE WHEN "TGSP2D" >= :tglAwal AND "TGSP2D" <= :tglAkhir THEN "RUPIAH" ELSE 0 END) AS real_pekan_ini,
        SUM(CASE WHEN "TGSP2D" <= :tglAkhir THEN "RUPIAH" ELSE 0 END) AS real_sd_pekan
    FROM monev2026.pa_realisasi_2026
    WHERE "KDDEPT" = '128'
    GROUP BY TRIM("KDPROGRAM")
),
master_program_unik AS (
    SELECT DISTINCT TRIM(kdprogram) AS kdprogram, nmprogram
    FROM dbref.t_program_2026
    WHERE kddept = '128'
),
gabungan AS (
    SELECT 
        COALESCE(p.kdprogram, r.kdprogram) AS kdprogram,
        COALESCE(prg.nmprogram, 'Program Lainnya') AS nmprogram,
        COALESCE(p.total_pagu, 0) AS total_pagu,
        COALESCE(r.real_w1, 0) AS real_w1,
        COALESCE(r.real_pekan_ini, 0) AS real_pekan_ini,
        COALESCE(r.real_sd_pekan, 0) AS real_sd_pekan
    FROM pagu_prog p
    FULL OUTER JOIN real_prog r ON p.kdprogram = r.kdprogram
    LEFT JOIN master_program_unik prg ON COALESCE(p.kdprogram, r.kdprogram) = prg.kdprogram
),
rekap_baris AS (
    SELECT 
        1 AS id_sort,
        nmprogram AS uraian,
        total_pagu,
        real_w1,
        real_pekan_ini,
        real_sd_pekan
    FROM gabungan
    UNION ALL
    SELECT 
        99 AS id_sort,
        'Total' AS uraian,
        SUM(total_pagu),
        SUM(real_w1),
        SUM(real_pekan_ini),
        SUM(real_sd_pekan)
    FROM gabungan
)
SELECT 
    uraian AS "Program",
    ROUND((total_pagu / 1000000000.0), 2) AS "Pagu",
    ROUND((real_w1 / 1000000000.0), 2) AS "Real s.d. W-1",
    COALESCE(ROUND((real_w1 / NULLIF(total_pagu, 0)) * 100, 2), 0) AS "% W-1",
    ROUND((real_pekan_ini / 1000000000.0), 2) AS "Real Pekan ini",
    COALESCE(ROUND((real_pekan_ini / NULLIF(total_pagu, 0)) * 100, 2), 0) AS "% Pekan ini",
    ROUND((real_sd_pekan / 1000000000.0), 2) AS "Real s.d. Pekan ini",
    COALESCE(ROUND((real_sd_pekan / NULLIF(total_pagu, 0)) * 100, 2), 0) AS "% s.d. Pekan ini"
FROM rekap_baris
ORDER BY id_sort ASC, total_pagu DESC;
  `;

  const sqlTabel2 = `
WITH pagu_fungsi AS (
    SELECT 
        LEFT(TRIM(kdfungsi), 2) AS kd_fungsi,
        SUM(pagu) AS total_pagu
    FROM monev2026.pagu_real_detail_harian_2026
    WHERE kddept = '128'
    GROUP BY LEFT(TRIM(kdfungsi), 2)
),
real_fungsi AS (
    SELECT 
        LEFT(TRIM(g.kdfungsi), 2) AS kd_fungsi,
        SUM(CASE WHEN r."TGSP2D" <= :tglSdPrev THEN r."RUPIAH" ELSE 0 END) AS real_w1,
        SUM(CASE WHEN r."TGSP2D" >= :tglAwal AND r."TGSP2D" <= :tglAkhir THEN r."RUPIAH" ELSE 0 END) AS real_pekan_ini,
        SUM(CASE WHEN r."TGSP2D" <= :tglAkhir THEN r."RUPIAH" ELSE 0 END) AS real_sd_pekan
    FROM monev2026.pa_realisasi_2026 r
    LEFT JOIN dbref.t_giat_2026 g 
        ON TRIM(r."KDDEPT") = TRIM(g.kddept)
        AND TRIM(r."KDUNIT") = TRIM(g.kdunit)
        AND TRIM(r."KDPROGRAM") = TRIM(g.kdprogram)
        AND TRIM(r."KDGIAT") = TRIM(g.kdgiat)
    WHERE r."KDDEPT" = '128'
    GROUP BY LEFT(TRIM(g.kdfungsi), 2)
),
gabungan AS (
    SELECT 
        COALESCE(p.kd_fungsi, r.kd_fungsi) AS kd_fungsi,
        CASE COALESCE(p.kd_fungsi, r.kd_fungsi)
            WHEN '01' THEN 'Pelayanan Umum'
            WHEN '02' THEN 'Pertahanan'
            WHEN '03' THEN 'Ketertiban dan Keamanan'
            WHEN '04' THEN 'Ekonomi'
            WHEN '05' THEN 'Perlindungan Lingkungan Hidup'
            WHEN '06' THEN 'Perumahan dan Fasilitas Umum'
            WHEN '07' THEN 'Kesehatan'
            WHEN '08' THEN 'Pariwisata'
            WHEN '09' THEN 'Agama'
            WHEN '10' THEN 'Pendidikan'
            WHEN '11' THEN 'Perlindungan Sosial'
            ELSE 'Fungsi Lainnya'
        END AS nm_fungsi,
        COALESCE(p.total_pagu, 0) AS total_pagu,
        COALESCE(r.real_w1, 0) AS real_w1,
        COALESCE(r.real_pekan_ini, 0) AS real_pekan_ini,
        COALESCE(r.real_sd_pekan, 0) AS real_sd_pekan
    FROM pagu_fungsi p
    FULL OUTER JOIN real_fungsi r ON p.kd_fungsi = r.kd_fungsi
),
rekap_baris AS (
    SELECT 
        1 AS id_sort,
        nm_fungsi AS uraian,
        total_pagu,
        real_w1,
        real_pekan_ini,
        real_sd_pekan
    FROM gabungan
    UNION ALL
    SELECT 
        99 AS id_sort,
        'Total' AS uraian,
        SUM(total_pagu),
        SUM(real_w1),
        SUM(real_pekan_ini),
        SUM(real_sd_pekan)
    FROM gabungan
)
SELECT 
    uraian AS "Fungsi",
    ROUND((total_pagu / 1000000000.0), 2) AS "Pagu",
    ROUND((real_w1 / 1000000000.0), 2) AS "Real s.d. W-1",
    COALESCE(ROUND((real_w1 / NULLIF(total_pagu, 0)) * 100, 2), 0) AS "% W-1",
    ROUND((real_pekan_ini / 1000000000.0), 2) AS "Real Pekan ini",
    COALESCE(ROUND((real_pekan_ini / NULLIF(total_pagu, 0)) * 100, 2), 0) AS "% Pekan ini",
    ROUND((real_sd_pekan / 1000000000.0), 2) AS "Real s.d. Pekan ini",
    COALESCE(ROUND((real_sd_pekan / NULLIF(total_pagu, 0)) * 100, 2), 0) AS "% s.d. Pekan ini"
FROM rekap_baris
ORDER BY id_sort ASC, total_pagu DESC;
  `;

  const sqlTabel3 = `
WITH pagu_akun AS (
    SELECT 
        LEFT(TRIM(kdakun), 2) AS jenbel,
        SUM(pagu) AS total_pagu
    FROM monev2026.pagu_real_detail_harian_2026
    WHERE kddept = '128' AND kdakun LIKE '5%'
    GROUP BY LEFT(TRIM(kdakun), 2)
),
real_akun AS (
    SELECT 
        LEFT(TRIM("KDAKUN"), 2) AS jenbel,
        SUM(CASE WHEN "TGSP2D" <= :tglSdPrev THEN "RUPIAH" ELSE 0 END) AS real_w1,
        SUM(CASE WHEN "TGSP2D" >= :tglAwal AND "TGSP2D" <= :tglAkhir THEN "RUPIAH" ELSE 0 END) AS real_pekan_ini,
        SUM(CASE WHEN "TGSP2D" <= :tglAkhir THEN "RUPIAH" ELSE 0 END) AS real_sd_pekan
    FROM monev2026.pa_realisasi_2026
    WHERE "KDDEPT" = '128' AND "KDAKUN" LIKE '5%'
    GROUP BY LEFT(TRIM("KDAKUN"), 2)
),
gabungan AS (
    SELECT 
        COALESCE(p.jenbel, r.jenbel) AS jenbel,
        CASE COALESCE(p.jenbel, r.jenbel)
            WHEN '51' THEN '51/ belanja pegawai'
            WHEN '52' THEN '52/ belanja barang (a.l. banper MBG, dll)'
            WHEN '53' THEN '53/ belanja modal (a.l. dapur)'
            WHEN '57' THEN '57/ belanja bantuan sosial'
            WHEN '58' THEN '58/ belanja lain-lain'
            ELSE CONCAT(COALESCE(p.jenbel, r.jenbel), '/ belanja lainnya')
        END AS nm_jenbel,
        COALESCE(p.total_pagu, 0) AS total_pagu,
        COALESCE(r.real_w1, 0) AS real_w1,
        COALESCE(r.real_pekan_ini, 0) AS real_pekan_ini,
        COALESCE(r.real_sd_pekan, 0) AS real_sd_pekan
    FROM pagu_akun p
    FULL OUTER JOIN real_akun r ON p.jenbel = r.jenbel
),
rekap_baris AS (
    SELECT 
        1 AS id_sort,
        jenbel,
        nm_jenbel AS uraian,
        total_pagu,
        real_w1,
        real_pekan_ini,
        real_sd_pekan
    FROM gabungan
    UNION ALL
    SELECT 
        99 AS id_sort,
        '99' AS jenbel,
        'Total' AS uraian,
        SUM(total_pagu),
        SUM(real_w1),
        SUM(real_pekan_ini),
        SUM(real_sd_pekan)
    FROM gabungan
)
SELECT 
    uraian AS "Jenis Belanja",
    ROUND((total_pagu / 1000000000.0), 2) AS "Pagu",
    ROUND((real_w1 / 1000000000.0), 2) AS "Real s.d. W-1",
    COALESCE(ROUND((real_w1 / NULLIF(total_pagu, 0)) * 100, 2), 0) AS "% W-1",
    ROUND((real_pekan_ini / 1000000000.0), 2) AS "Real Pekan ini",
    COALESCE(ROUND((real_pekan_ini / NULLIF(total_pagu, 0)) * 100, 2), 0) AS "% Pekan ini",
    ROUND((real_sd_pekan / 1000000000.0), 2) AS "Real s.d. Pekan ini",
    COALESCE(ROUND((real_sd_pekan / NULLIF(total_pagu, 0)) * 100, 2), 0) AS "% s.d. Pekan ini"
FROM rekap_baris
ORDER BY id_sort ASC, jenbel ASC;
  `;

  const sqlTabel4 = `
WITH mapping_sasaran AS (
    SELECT 'DT' AS kdprogram, 101 AS id_sort, 'MBG Santri' AS uraian, '7072' AS kdgiat, 'QEA' AS kdoutput, '006' AS kdsoutput UNION ALL
    SELECT 'DT', 102, 'MBG SD/MI/sederajat', '7072', 'QEA', '002' UNION ALL
    SELECT 'DT', 103, 'MBG PAUD/RA/TK/sederajat', '7072', 'QEA', '001' UNION ALL
    SELECT 'DT', 104, 'MBG SLB', '7072', 'QEA', '005' UNION ALL
    SELECT 'DT', 105, 'MBG SMA/MA/SMK/sederajat', '7072', 'QEA', '004' UNION ALL
    SELECT 'DT', 106, 'MBG SMP/MTs/sederajat', '7072', 'QEA', '003' UNION ALL
    SELECT 'DT', 107, 'MBG Balita', '7073', 'QEA', '005' UNION ALL
    SELECT 'DT', 108, 'MBG Ibu Hamil', '7073', 'QEA', '002' UNION ALL
    SELECT 'DT', 109, 'MBG Ibu Menyusui', '7073', 'QEA', '006' UNION ALL
    SELECT 'DT', 110, 'MBG sasaran lainnya lingkup kesehatan', '7073', 'QEA', '007' UNION ALL
    SELECT 'DT', 111, 'MBG sasaran lainnya lingkup pendidikan', '7072', 'QEA', '007' UNION ALL
    SELECT 'WA', 201, 'Layanan Perkantoran', 'XXXX', 'YYY', 'ZZZ' UNION ALL
    SELECT 'WA', 202, 'Sarana Teknologi Informasi Terintegrasi Untuk Mendukung SPPG', 'AAAA', 'BBB', 'CCC'
),
penerima_data AS (
    SELECT 
        CASE
            WHEN id_penerima = '7' THEN 'MBG Santri'
            WHEN id_penerima IN ('1', '17', '18') THEN 'MBG PAUD/RA/TK/sederajat'
            WHEN id_penerima IN ('19', '20', '8', '9', '21', '22') THEN 'MBG SD/MI/sederajat'
            WHEN id_penerima = '2' THEN 'MBG SLB'
            WHEN id_penerima IN ('12', '13', '14', '15', '24', '16') THEN 'MBG SMA/MA/SMK/sederajat'
            WHEN id_penerima IN ('10', '11', '23') THEN 'MBG SMP/MTs/sederajat'
            WHEN id_penerima = '4' THEN 'MBG Balita'
            WHEN id_penerima = '5' THEN 'MBG Ibu Hamil'
            WHEN id_penerima = '6' THEN 'MBG Ibu Menyusui'
            WHEN id_penerima IN ('25', '26') THEN 'MBG sasaran lainnya lingkup kesehatan'
            WHEN id_penerima IN ('3', '31', '32') THEN 'MBG sasaran lainnya lingkup pendidikan'
            ELSE 'Lainnya'
        END AS uraian_sasaran,
        SUM(nilai) AS jml_penerima
    FROM data_bgn_2025.a_mbg_penerima_2026
    WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_penerima_2026)
    GROUP BY 1
),
pagu_detail AS (
    SELECT 
        TRIM(kdprogram) AS kdprogram,
        TRIM(kdgiat) AS kdgiat,
        TRIM(kdoutput) AS kdoutput,
        TRIM(kdsoutput) AS kdsoutput,
        SUM(pagu) AS pagu
    FROM monev2026.m_detail_harian_2026
    WHERE kddept = '128' AND TRIM(kdprogram) IN ('DT', 'WA')
    GROUP BY TRIM(kdprogram), TRIM(kdgiat), TRIM(kdoutput), TRIM(kdsoutput)
),
real_detail AS (
    SELECT 
        TRIM(kdprogram) AS kdprogram,
        TRIM(kdgiat) AS kdgiat,
        TRIM(kdoutput) AS kdoutput,
        TRIM(kdsoutput) AS kdsoutput,
        SUM(CASE WHEN tglsp2d <= :tglAkhir THEN realisasi ELSE 0 END) AS real_sd_pekan,
        SUM(CASE WHEN tglsp2d >= :tglAwal AND tglsp2d <= :tglAkhir THEN realisasi ELSE 0 END) AS real_pekan_ini
    FROM monev2026.a_realisasi_bgn_2026
    WHERE kddept = '128' AND TRIM(kdprogram) IN ('DT', 'WA')
    GROUP BY TRIM(kdprogram), TRIM(kdgiat), TRIM(kdoutput), TRIM(kdsoutput)
),
combined_detail AS (
    SELECT 
        COALESCE(p.kdprogram, r.kdprogram) AS kdprogram,
        COALESCE(p.kdgiat, r.kdgiat) AS kdgiat,
        COALESCE(p.kdoutput, r.kdoutput) AS kdoutput,
        COALESCE(p.kdsoutput, r.kdsoutput) AS kdsoutput,
        COALESCE(p.pagu, 0) AS pagu,
        COALESCE(r.real_sd_pekan, 0) AS real_sd_pekan,
        COALESCE(r.real_pekan_ini, 0) AS real_pekan_ini
    FROM pagu_detail p
    FULL OUTER JOIN real_detail r 
        ON p.kdprogram = r.kdprogram 
        AND p.kdgiat = r.kdgiat 
        AND p.kdoutput = r.kdoutput 
        AND p.kdsoutput = r.kdsoutput
),
rekap_mapping AS (
    SELECT 
        m.kdprogram,
        m.id_sort,
        m.uraian,
        COALESCE(c.pagu, 0) AS pagu,
        COALESCE(c.real_sd_pekan, 0) AS real_sd_pekan,
        COALESCE(c.real_pekan_ini, 0) AS real_pekan_ini,
        COALESCE(pn.jml_penerima, 0) AS jml_penerima
    FROM mapping_sasaran m
    LEFT JOIN combined_detail c
        ON m.kdprogram = c.kdprogram
        AND m.kdgiat = c.kdgiat 
        AND m.kdoutput = c.kdoutput 
        AND m.kdsoutput = c.kdsoutput
    LEFT JOIN penerima_data pn ON m.uraian = pn.uraian_sasaran
),
rekap_lainnya_dt AS (
    SELECT 
        'DT' AS kdprogram, 113 AS id_sort, 'Lainnya' AS uraian,
        SUM(COALESCE(c.pagu, 0)) AS pagu,
        SUM(COALESCE(c.real_sd_pekan, 0)) AS real_sd_pekan,
        SUM(COALESCE(c.real_pekan_ini, 0)) AS real_pekan_ini,
        0 AS jml_penerima
    FROM combined_detail c
    LEFT JOIN mapping_sasaran m 
        ON c.kdprogram = m.kdprogram AND c.kdgiat = m.kdgiat AND c.kdoutput = m.kdoutput AND c.kdsoutput = m.kdsoutput
    WHERE c.kdprogram = 'DT' AND m.kdprogram IS NULL
    GROUP BY c.kdprogram
    HAVING SUM(COALESCE(c.pagu, 0)) != 0 OR SUM(COALESCE(c.real_sd_pekan, 0)) != 0
),
rekap_lainnya_wa AS (
    SELECT 
        'WA' AS kdprogram, 203 AS id_sort, 'Lainnya' AS uraian,
        SUM(COALESCE(c.pagu, 0)) AS pagu,
        SUM(COALESCE(c.real_sd_pekan, 0)) AS real_sd_pekan,
        SUM(COALESCE(c.real_pekan_ini, 0)) AS real_pekan_ini,
        0 AS jml_penerima
    FROM combined_detail c
    LEFT JOIN mapping_sasaran m 
        ON c.kdprogram = m.kdprogram AND c.kdgiat = m.kdgiat AND c.kdoutput = m.kdoutput AND c.kdsoutput = m.kdsoutput
    WHERE c.kdprogram = 'WA' AND m.kdprogram IS NULL
    GROUP BY c.kdprogram
    HAVING SUM(COALESCE(c.pagu, 0)) != 0 OR SUM(COALESCE(c.real_sd_pekan, 0)) != 0
),
rekap_subtotal_mbg AS (
    SELECT 
        'DT' AS kdprogram, 112 AS id_sort, 'Sub MBG (Banper)' AS uraian,
        SUM(pagu) AS pagu, SUM(real_sd_pekan) AS real_sd_pekan, SUM(real_pekan_ini) AS real_pekan_ini, SUM(jml_penerima) AS jml_penerima
    FROM rekap_mapping WHERE kdprogram = 'DT'
),
total_dt AS (
    SELECT 
        'DT' AS kdprogram, 100 AS id_sort, 'Pemenuhan Gizi Nasional' AS uraian,
        SUM(pagu) AS pagu, SUM(real_sd_pekan) AS real_sd_pekan, SUM(real_pekan_ini) AS real_pekan_ini,
        (SELECT SUM(jml_penerima) FROM penerima_data) AS jml_penerima
    FROM (
        SELECT pagu, real_sd_pekan, real_pekan_ini FROM rekap_mapping WHERE kdprogram = 'DT'
        UNION ALL SELECT pagu, real_sd_pekan, real_pekan_ini FROM rekap_lainnya_dt
    ) sub
),
total_wa AS (
    SELECT 
        'WA' AS kdprogram, 200 AS id_sort, 'Dukungan Manajemen' AS uraian,
        SUM(pagu) AS pagu, SUM(real_sd_pekan) AS real_sd_pekan, SUM(real_pekan_ini) AS real_pekan_ini, 0 AS jml_penerima
    FROM (
        SELECT pagu, real_sd_pekan, real_pekan_ini FROM rekap_mapping WHERE kdprogram = 'WA'
        UNION ALL SELECT pagu, real_sd_pekan, real_pekan_ini FROM rekap_lainnya_wa
    ) sub
),
grand_total AS (
    SELECT 
        'ALL' AS kdprogram, 999 AS id_sort, 'Total' AS uraian,
        SUM(pagu) AS pagu, SUM(real_sd_pekan) AS real_sd_pekan, SUM(real_pekan_ini) AS real_pekan_ini, SUM(jml_penerima) AS jml_penerima
    FROM (
        SELECT pagu, real_sd_pekan, real_pekan_ini, jml_penerima FROM total_dt
        UNION ALL SELECT pagu, real_sd_pekan, real_pekan_ini, jml_penerima FROM total_wa
    ) sub
),
semua_baris AS (
    SELECT * FROM total_dt
    UNION ALL SELECT * FROM rekap_mapping WHERE kdprogram = 'DT'
    UNION ALL SELECT * FROM rekap_subtotal_mbg
    UNION ALL SELECT * FROM rekap_lainnya_dt
    UNION ALL SELECT * FROM total_wa
    UNION ALL SELECT * FROM rekap_mapping WHERE kdprogram = 'WA'
    UNION ALL SELECT * FROM rekap_lainnya_wa
    UNION ALL SELECT * FROM grand_total
)
SELECT 
    uraian AS "Belanja per Program",
    ROUND((pagu / 1000000000.0), 2) AS "Pagu (Miliar)",
    ROUND((real_sd_pekan / 1000000000.0), 2) AS "Real s.d. Pekan ini",
    ROUND((real_pekan_ini / 1000000000.0), 2) AS "Real Pekan ini",
    COALESCE(ROUND((real_pekan_ini / NULLIF(pagu, 0)) * 100, 2), 0) AS "% Pekan ini",
    NULLIF(jml_penerima, 0) AS "Jlh Penerima s.d. Pekan ini"
FROM semua_baris
ORDER BY id_sort ASC;
  `;

  const replacements = { tglSdPrev, tglAwal, tglAkhir };

  const [tabel1, tabel2, tabel3, tabel4] = await Promise.all([
    sequelizeMonev.query(sqlTabel1, { replacements, type: QueryTypes.SELECT }),
    sequelizeMonev.query(sqlTabel2, { replacements, type: QueryTypes.SELECT }),
    sequelizeMonev.query(sqlTabel3, { replacements, type: QueryTypes.SELECT }),
    sequelizeMonev.query(sqlTabel4, { replacements, type: QueryTypes.SELECT }),
  ]);

  return { tabel1, tabel2, tabel3, tabel4 };
}

// ─────────────────────────────────────────────────────────────────────────────
// Progres Spasial MBG — per Provinsi
// GET /weekly/spasial-mbg?tglAwal=YYYY-MM-DD&tglAkhir=YYYY-MM-DD
// ─────────────────────────────────────────────────────────────────────────────

export interface SpasialMbgRow {
  PROVINSI: string;
  "SPPG *": number;
  "PENERIMA (JUTA)*": number;
  "TENAGA KERJA (RIBU)*": number;
  "REALISASI (MILIAR)**": number;
}

export async function fetchSpasialMbg(params: {
  tglAwal?: string;
  tglAkhir?: string;
}): Promise<SpasialMbgRow[]> {
  const {
    tglAwal  = "2026-01-01",
    tglAkhir = new Date().toISOString().slice(0, 10),
  } = params;

  const sql = `
    WITH realisasi_prov AS (
      SELECT
        TRIM(ref.kdprov)   AS kdprov,
        SUM(r.nilai)       AS total_realisasi
      FROM data_bgn_2025.realisasi_mbg_detail_2026 r
      JOIN bot.ref_sppg ref ON TRIM(r.norekening) = TRIM(ref.norekening)
      WHERE r.tglsp2d >= :tglAwal
        AND r.tglsp2d <= :tglAkhir
      GROUP BY TRIM(ref.kdprov)
    )
    SELECT
      UPPER(s.wilnama)                                                    AS "PROVINSI",
      COALESCE(s.jumlahsppg, 0)                                          AS "SPPG *",
      COALESCE(ROUND((s.jumlahpenerima / 1000000.0), 2), 0)              AS "PENERIMA (JUTA)*",
      COALESCE(ROUND((s.jumlahpetugas  / 1000.0),    2), 0)              AS "TENAGA KERJA (RIBU)*",
      COALESCE(ROUND((rp.total_realisasi / 1000000000.0), 2), 0)         AS "REALISASI (MILIAR)**"
    FROM data_bgn_2025.data_summary_prov s
    LEFT JOIN realisasi_prov rp ON TRIM(s.wilkode) = rp.kdprov
    WHERE s.tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.data_summary_prov)
    ORDER BY s.wilnama ASC;
  `;

  const data = await sequelizeMonev.query<SpasialMbgRow>(sql, {
    replacements: { tglAwal, tglAkhir },
    type: QueryTypes.SELECT,
  });

  // Compute totals row
  const total: SpasialMbgRow = {
    PROVINSI: "TOTAL",
    "SPPG *":               data.reduce((s, r) => s + Number(r["SPPG *"])                , 0),
    "PENERIMA (JUTA)*":     Math.round(data.reduce((s, r) => s + Number(r["PENERIMA (JUTA)*"])    , 0) * 100) / 100,
    "TENAGA KERJA (RIBU)*": Math.round(data.reduce((s, r) => s + Number(r["TENAGA KERJA (RIBU)*"]) , 0) * 100) / 100,
    "REALISASI (MILIAR)**": Math.round(data.reduce((s, r) => s + Number(r["REALISASI (MILIAR)**"]) , 0) * 100) / 100,
  };

  return [...data, total];
}

// ─────────────────────────────────────────────────────────────────────────────
// Spasial MBG — Pie Chart Penerima
// GET /weekly/spasial-mbg/pie-penerima
// ─────────────────────────────────────────────────────────────────────────────

export interface SpasialPiePenerimaRow {
  "Nilai Slice Biru (Aktual)": number;
  "Nilai Slice Kuning (Sisa Target)": number;
  "Legend Aktual": string;
  "Legend Potensi": string;
  "Teks Tengah Donut": string;
}

export async function fetchSpasialMbgPiePenerima(): Promise<SpasialPiePenerimaRow[]> {
  const sql = `
    WITH target_data AS (
      SELECT SUM(CAST(NULLIF(TRIM(total), '') AS NUMERIC)) AS potensi_penerima
      FROM data_bgn_2025.target_penerima
    ),
    actual_data AS (
      SELECT SUM(nilai) AS jumlah_penerima
      FROM data_bgn_2025.a_mbg_penerima_2026
      WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_penerima_2026)
    )
    SELECT
      COALESCE(a.jumlah_penerima, 0)                                      AS "Nilai Slice Biru (Aktual)",
      COALESCE(t.potensi_penerima - a.jumlah_penerima, 0)                 AS "Nilai Slice Kuning (Sisa Target)",
      CONCAT('Jumlah Penerima sebesar ', ROUND((a.jumlah_penerima / 1000000.0), 2), ' Juta') AS "Legend Aktual",
      CONCAT('Potensi Penerima sebesar ', ROUND((t.potensi_penerima / 1000000.0), 2), ' Juta') AS "Legend Potensi",
      CONCAT(
        REPLACE(
          CAST(ROUND((a.jumlah_penerima / NULLIF(t.potensi_penerima, 0)) * 100, 2) AS VARCHAR),
          '.', ','
        ),
        '%'
      ) AS "Teks Tengah Donut"
    FROM actual_data a
    CROSS JOIN target_data t;
  `;
  return sequelizeMonev.query<SpasialPiePenerimaRow>(sql, { type: QueryTypes.SELECT });
}

// ─────────────────────────────────────────────────────────────────────────────
// Spasial MBG — Pie Chart SPPG
// GET /weekly/spasial-mbg/pie-sppg
// ─────────────────────────────────────────────────────────────────────────────

export interface SpasialPieSppgRow {
  "Nilai Slice Hijau (Aktual)": number;
  "Nilai Slice Merah (Sisa Target)": number;
  "Legend Aktual": string;
  "Legend Rencana": string;
  "Teks Tengah Donut": string;
}

export async function fetchSpasialMbgPieSppg(): Promise<SpasialPieSppgRow[]> {
  const sql = `
    WITH target_data AS (
      SELECT 30000.0 AS rencana_sppg
    ),
    actual_data AS (
      SELECT COALESCE(SUM(nilai), 0) AS jumlah_sppg
      FROM data_bgn_2025.a_mbg_sppg_2026
      WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.a_mbg_sppg_2026)
    )
    SELECT
      a.jumlah_sppg                                                         AS "Nilai Slice Hijau (Aktual)",
      GREATEST(0, t.rencana_sppg - a.jumlah_sppg)                          AS "Nilai Slice Merah (Sisa Target)",
      CONCAT('Jumlah SPPG sebanyak ', REPLACE(TO_CHAR(a.jumlah_sppg, 'FM999,999,999'), ',', '.'))    AS "Legend Aktual",
      CONCAT('Rencana SPPG sebanyak ', REPLACE(TO_CHAR(t.rencana_sppg, 'FM999,999,999'), ',', '.')) AS "Legend Rencana",
      CONCAT(
        REPLACE(
          CAST(ROUND((a.jumlah_sppg / NULLIF(t.rencana_sppg, 0)) * 100, 2) AS VARCHAR),
          '.', ','
        ),
        '%'
      ) AS "Teks Tengah Donut"
    FROM actual_data a
    CROSS JOIN target_data t;
  `;
  return sequelizeMonev.query<SpasialPieSppgRow>(sql, { type: QueryTypes.SELECT });
}

// ─────────────────────────────────────────────────────────────────────────────
// Spasial MBG — Bar Chart Top-10 Penerima per Provinsi
// GET /weekly/spasial-mbg/bar-top10
// ─────────────────────────────────────────────────────────────────────────────

export interface SpasialBarTop10Row {
  Wilayah: string;
  "Jumlah Penerima": number;
}

export async function fetchSpasialMbgBarTop10(): Promise<SpasialBarTop10Row[]> {
  const sql = `
    SELECT
      UPPER(TRIM(wilnama))                                                  AS "Wilayah",
      COALESCE(ROUND((jumlahpenerima / 1000000.0), 2), 0)                  AS "Jumlah Penerima"
    FROM data_bgn_2025.data_summary_prov
    WHERE tgtarik = (SELECT MAX(tgtarik) FROM data_bgn_2025.data_summary_prov)
    ORDER BY jumlahpenerima DESC
    LIMIT 10;
  `;
  return sequelizeMonev.query<SpasialBarTop10Row>(sql, { type: QueryTypes.SELECT });
}



