-- Optimization for KKP Monitoring and Kendala queries
-- Target schema: laporan_2023

-- 1. Index for monev_kkp_kendala (used in getKendala and saveKendala)
-- The query filter is usually on (tahun, triwulan, kdsatker)
CREATE INDEX IF NOT EXISTS idx_monev_kkp_kendala_lookup 
ON "laporan_2023"."monev_kkp_kendala" (tahun, triwulan, kdsatker);

-- 2. Index for monev_kkp_satker (used in getKkpSatkerDetail)
-- The query filter/join is usually on (kdsatker, tahun)
CREATE INDEX IF NOT EXISTS idx_monev_kkp_satker_lookup
ON "laporan_2023"."monev_kkp_satker" (kdsatker, tahun);

-- 3. Additional index for kdkppn/kdkanwil lookups if they exist in these tables
-- to speed up regional aggregations
CREATE INDEX IF NOT EXISTS idx_monev_kkp_satker_kppn
ON "laporan_2023"."monev_kkp_satker" (kdkppn, kdkanwil);
