CREATE TABLE IF NOT EXISTS db_ikpa (
    id SERIAL PRIMARY KEY,
    kanwil VARCHAR(255),
    nota_dinas VARCHAR(255),
    kppn VARCHAR(255),
    satker VARCHAR(255),
    indikator VARCHAR(255),
    dokumen VARCHAR(255),
    status VARCHAR(50),
    tanggal TIMESTAMP WITH TIME ZONE,
    keterangan TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_db_ikpa_satker ON db_ikpa (satker);