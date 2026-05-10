-- Migration: Create Aggregate Tables for Realisasi Harian
-- This significantly speeds up the dashboard/weekly queries by avoiding full scans of pa_realisasi.

-- 1. Create aggregate table for 2026
CREATE TABLE IF NOT EXISTS monev2026.agregat_realisasi_harian_2026 (
    tgsp2d DATE NOT NULL,
    kddept VARCHAR(3) NOT NULL,
    jenbel VARCHAR(2) NOT NULL,
    total_rupiah NUMERIC NOT NULL,
    PRIMARY KEY (tgsp2d, kddept, jenbel)
);

-- Backfill 2026 data
TRUNCATE TABLE monev2026.agregat_realisasi_harian_2026;

INSERT INTO monev2026.agregat_realisasi_harian_2026 (tgsp2d, kddept, jenbel, total_rupiah)
SELECT 
    "TGSP2D" AS tgsp2d,
    "KDDEPT" AS kddept,
    LEFT("KDAKUN", 2) AS jenbel,
    SUM("RUPIAH") AS total_rupiah
FROM monev2026.pa_realisasi_2026
WHERE "TGSP2D" IS NOT NULL
GROUP BY "TGSP2D", "KDDEPT", LEFT("KDAKUN", 2);

-- Create Index for fast date range querying
CREATE INDEX IF NOT EXISTS idx_agg_real_2026_tgsp2d ON monev2026.agregat_realisasi_harian_2026 (tgsp2d);

-- 2. Create aggregate table for 2025
CREATE TABLE IF NOT EXISTS monev2025.agregat_realisasi_harian_2025 (
    tgsp2d DATE NOT NULL,
    kddept VARCHAR(3) NOT NULL,
    jenbel VARCHAR(2) NOT NULL,
    total_rupiah NUMERIC NOT NULL,
    PRIMARY KEY (tgsp2d, kddept, jenbel)
);

-- Backfill 2025 data
TRUNCATE TABLE monev2025.agregat_realisasi_harian_2025;

INSERT INTO monev2025.agregat_realisasi_harian_2025 (tgsp2d, kddept, jenbel, total_rupiah)
SELECT 
    tgsp2d,
    kddept,
    LEFT(kdakun, 2) AS jenbel,
    SUM(rupiah) AS total_rupiah
FROM monev2025.pa_realisasi_2025
WHERE tgsp2d IS NOT NULL
GROUP BY tgsp2d, kddept, LEFT(kdakun, 2);

-- Create Index for fast date range querying
CREATE INDEX IF NOT EXISTS idx_agg_real_2025_tgsp2d ON monev2025.agregat_realisasi_harian_2025 (tgsp2d);
