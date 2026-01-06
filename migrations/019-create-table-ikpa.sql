CREATE SCHEMA IF NOT EXISTS ikpa;

CREATE TABLE IF NOT EXISTS ikpa.db_ikpa (
    id SERIAL PRIMARY KEY,
    kdkanwil VARCHAR(255),
    nota_dinas VARCHAR(255),
    kdkppn VARCHAR(255),
    kdsatker VARCHAR(255),
    indikator VARCHAR(255),
    dokumen VARCHAR(255),
    status VARCHAR(50),
    tanggal TIMESTAMP WITH TIME ZONE,
    keterangan TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_db_ikpa_kdsatker ON ikpa.db_ikpa (kdsatker);