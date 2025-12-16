-- Dispensasi Module Database Indexes
-- These indexes optimize common filter queries
-- Execute on laporan_2023 database

-- Check existing indexes first
SELECT tablename, indexname, indexdef 
FROM pg_indexes 
WHERE tablename LIKE 'dispensasi%' 
ORDER BY tablename, indexname;

-- Create indexes for dispensasi_spm table
CREATE INDEX IF NOT EXISTS idx_dispensasi_spm_kddept ON dispensasi_spm(kddept);
CREATE INDEX IF NOT EXISTS idx_dispensasi_spm_kdkanwil ON dispensasi_spm(kdkanwil);
CREATE INDEX IF NOT EXISTS idx_dispensasi_spm_kdkppn ON dispensasi_spm(kdkppn);
CREATE INDEX IF NOT EXISTS idx_dispensasi_spm_kdsatker ON dispensasi_spm(kdsatker);
CREATE INDEX IF NOT EXISTS idx_dispensasi_spm_tahun ON dispensasi_spm(tahun);
CREATE INDEX IF NOT EXISTS idx_dispensasi_spm_status ON dispensasi_spm(status);

-- Composite indexes for common queries
CREATE INDEX IF NOT EXISTS idx_dispensasi_spm_tahun_kdkanwil 
ON dispensasi_spm(tahun, kdkanwil);

CREATE INDEX IF NOT EXISTS idx_dispensasi_spm_tahun_kddept_status 
ON dispensasi_spm(tahun, kddept, status);

-- Create indexes for dispensasi_kontrak table
CREATE INDEX IF NOT EXISTS idx_dispensasi_kontrak_kddept ON dispensasi_kontrak(kddept);
CREATE INDEX IF NOT EXISTS idx_dispensasi_kontrak_kdkanwil ON dispensasi_kontrak(kdkanwil);
CREATE INDEX IF NOT EXISTS idx_dispensasi_kontrak_kdkppn ON dispensasi_kontrak(kdkppn);
CREATE INDEX IF NOT EXISTS idx_dispensasi_kontrak_kdsatker ON dispensasi_kontrak(kdsatker);
CREATE INDEX IF NOT EXISTS idx_dispensasi_kontrak_tahun ON dispensasi_kontrak(tahun);
CREATE INDEX IF NOT EXISTS idx_dispensasi_kontrak_status ON dispensasi_kontrak(status);

CREATE INDEX IF NOT EXISTS idx_dispensasi_kontrak_tahun_kdkanwil 
ON dispensasi_kontrak(tahun, kdkanwil);

CREATE INDEX IF NOT EXISTS idx_dispensasi_kontrak_tahun_kddept_status 
ON dispensasi_kontrak(tahun, kddept, status);

-- Create indexes for dispensasi_tup table
CREATE INDEX IF NOT EXISTS idx_dispensasi_tup_kddept ON dispensasi_tup(kddept);
CREATE INDEX IF NOT EXISTS idx_dispensasi_tup_kdkanwil ON dispensasi_tup(kdkanwil);
CREATE INDEX IF NOT EXISTS idx_dispensasi_tup_kdkppn ON dispensasi_tup(kdkppn);
CREATE INDEX IF NOT EXISTS idx_dispensasi_tup_kdsatker ON dispensasi_tup(kdsatker);
CREATE INDEX IF NOT EXISTS idx_dispensasi_tup_tahun ON dispensasi_tup(tahun);
CREATE INDEX IF NOT EXISTS idx_dispensasi_tup_status ON dispensasi_tup(status);

CREATE INDEX IF NOT EXISTS idx_dispensasi_tup_tahun_kdkanwil 
ON dispensasi_tup(tahun, kdkanwil);

CREATE INDEX IF NOT EXISTS idx_dispensasi_tup_tahun_kddept_status 
ON dispensasi_tup(tahun, kddept, status);

-- Run ANALYZE to update table statistics
ANALYZE dispensasi_spm;
ANALYZE dispensasi_kontrak;
ANALYZE dispensasi_tup;

-- Monitor query performance
-- Use this to understand execution plans:
-- EXPLAIN ANALYZE SELECT * FROM dispensasi_spm WHERE tahun = 2025 AND kdkanwil = 'XX' LIMIT 15;
