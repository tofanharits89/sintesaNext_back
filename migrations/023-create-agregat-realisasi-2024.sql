-- Migration: Create Aggregate Table for Realisasi Harian 2024

CREATE TABLE IF NOT EXISTS monev2024.agregat_realisasi_harian_2024 (
    tgsp2d DATE NOT NULL,
    kddept VARCHAR(3) NOT NULL,
    jenbel VARCHAR(2) NOT NULL,
    total_rupiah NUMERIC NOT NULL,
    PRIMARY KEY (tgsp2d, kddept, jenbel)
);

-- Backfill 2024 data
TRUNCATE TABLE monev2024.agregat_realisasi_harian_2024;

INSERT INTO monev2024.agregat_realisasi_harian_2024 (tgsp2d, kddept, jenbel, total_rupiah)
SELECT 
    "TGSP2D" AS tgsp2d,
    "KDDEPT" AS kddept,
    LEFT("KDAKUN", 2) AS jenbel,
    SUM("RUPIAH") AS total_rupiah
FROM monev2024.pa_realisasi_2024
WHERE "TGSP2D" IS NOT NULL
GROUP BY "TGSP2D", "KDDEPT", LEFT("KDAKUN", 2);

-- Create Index for fast date range querying
CREATE INDEX IF NOT EXISTS idx_agg_real_2024_tgsp2d ON monev2024.agregat_realisasi_harian_2024 (tgsp2d);
