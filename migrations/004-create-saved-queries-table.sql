-- Saved Queries System Database Migration
-- Creates table for storing user's saved query configurations

-- Create saved_queries table
CREATE TABLE IF NOT EXISTS saved_queries (
    id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin PRIMARY KEY DEFAULT (UUID()),
    name VARCHAR(255) NOT NULL,
    description TEXT,
    report_params JSON NOT NULL,
    active_filters JSON NOT NULL,
    filter_values JSON NOT NULL,
    user_id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    
    -- Foreign key constraint
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    
    -- Unique constraint to prevent duplicate query names per user
    UNIQUE KEY unique_user_query_name (user_id, name)
);

-- Create indexes for performance
CREATE INDEX idx_saved_queries_user_id ON saved_queries(user_id);
CREATE INDEX idx_saved_queries_created_at ON saved_queries(created_at DESC);
CREATE INDEX idx_saved_queries_name ON saved_queries(name);

-- Create trigger for updated_at timestamp
DROP TRIGGER IF EXISTS update_saved_queries_updated_at;

DELIMITER $$
CREATE TRIGGER update_saved_queries_updated_at 
    BEFORE UPDATE ON saved_queries 
    FOR EACH ROW 
BEGIN
    SET NEW.updated_at = CURRENT_TIMESTAMP;
END$$
DELIMITER ;

-- Insert sample data for testing
INSERT IGNORE INTO saved_queries (id, name, description, report_params, active_filters, filter_values, user_id)
SELECT 
    'sq-sample-001' as id,
    'Sample Query - Monthly Report' as name,
    'A sample saved query for monthly financial reports' as description,
    JSON_OBJECT(
        'tahun', '2024',
        'tipeLaporan', 'bulanan',
        'pembulatan', 'ribuan'
    ) as report_params,
    JSON_ARRAY('kode_ba', 'jenis_belanja') as active_filters,
    JSON_OBJECT(
        'kode_ba', JSON_ARRAY('015', '042'),
        'jenis_belanja', JSON_ARRAY('51', '52')
    ) as filter_values,
    u.id as user_id
FROM users u 
WHERE u.username = 'superadmin'
LIMIT 1;

INSERT IGNORE INTO saved_queries (id, name, description, report_params, active_filters, filter_values, user_id)
SELECT 
    'sq-sample-002' as id,
    'Sample Query - Quarterly Analysis' as name,
    'A sample saved query for quarterly budget analysis' as description,
    JSON_OBJECT(
        'tahun', '2024',
        'tipeLaporan', 'triwulanan',
        'pembulatan', 'jutaan'
    ) as report_params,
    JSON_ARRAY('kode_ba', 'wilayah') as active_filters,
    JSON_OBJECT(
        'kode_ba', JSON_ARRAY('015'),
        'wilayah', JSON_ARRAY('31', '32')
    ) as filter_values,
    u.id as user_id
FROM users u 
WHERE u.username = 'coadmin'
LIMIT 1;

COMMIT;