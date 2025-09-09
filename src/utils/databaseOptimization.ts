import logger from "../config/logger.js";

// Types
type IndexConfig = { name: string; fields: string[]; type?: string; unique?: boolean; description?: string };

// Index recommendations
export const MESSAGING_INDEXES: Record<string, IndexConfig[]> = {
  messages: [
    { name: "idx_messages_conversation_created", fields: ["conversation_id", "createdAt"], type: "BTREE", description: "Optimize conversation message retrieval with chronological ordering" },
    { name: "idx_messages_sender_created", fields: ["sender_id", "createdAt"], type: "BTREE", description: "Optimize user message history queries" },
    { name: "idx_messages_recipient_created", fields: ["recipient_id", "createdAt"], type: "BTREE", description: "Optimize recipient message queries" },
    { name: "idx_messages_content_search", fields: ["content"], type: "FULLTEXT", description: "Enable full-text search on message content" },
    { name: "idx_messages_deleted_created", fields: ["is_deleted", "createdAt"], type: "BTREE", description: "Optimize queries filtering deleted messages" },
    { name: "idx_messages_type_created", fields: ["type", "createdAt"], type: "BTREE", description: "Optimize queries by message type" },
  ],
  conversations: [
    { name: "idx_conversations_participant1_updated", fields: ["participant1_id", "updatedAt"], type: "BTREE", description: "Optimize participant conversation listing" },
    { name: "idx_conversations_participant2_updated", fields: ["participant2_id", "updatedAt"], type: "BTREE", description: "Optimize participant conversation listing" },
    { name: "idx_conversations_participants", fields: ["participant1_id", "participant2_id"], type: "BTREE", unique: true, description: "Ensure unique participant pairs and optimize lookups" },
    { name: "idx_conversations_last_message", fields: ["last_message_id"], type: "BTREE", description: "Optimize last message retrieval" },
  ],
  messageStatus: [
    { name: "idx_message_status_message_user", fields: ["message_id", "user_id"], type: "BTREE", unique: true, description: "Ensure unique message-user status pairs" },
    { name: "idx_message_status_user_read", fields: ["user_id", "is_read"], type: "BTREE", description: "Optimize unread message count queries" },
    { name: "idx_message_status_message_delivered", fields: ["message_id", "status"], type: "BTREE", description: "Optimize delivery status queries" },
    { name: "idx_message_status_read_at", fields: ["read_at"], type: "BTREE", description: "Optimize read timestamp queries" },
  ],
  users: [
    { name: "idx_users_username_active", fields: ["username", "is_active"], type: "BTREE", description: "Optimize user lookup for messaging" },
    { name: "idx_users_email_active", fields: ["email", "is_active"], type: "BTREE", description: "Optimize user lookup by email" },
  ],
};

// Optimized SQL patterns
export const OPTIMIZED_QUERIES = {
  getConversationMessages: `
    SELECT m., 
           u1.username as sender_username, u1.name as sender_name,
           u2.username as recipient_username, u2.name as recipient_name,
           ms.is_read, ms.read_at, ms.status
    FROM messages m
    JOIN users u1 ON m.sender_id = u1.id
    JOIN users u2 ON m.recipient_id = u2.id
    LEFT JOIN message_status ms ON m.id = ms.message_id AND ms.user_id = ?
    WHERE m.conversation_id = ? AND m.is_deleted = false
    ORDER BY m.createdAt DESC
    LIMIT ? OFFSET ?
  `,
  getUserConversations: `
    SELECT c., 
           lm.content as last_message_content,
           lm.createdAt as last_message_at,
           lm.sender_id as last_message_sender_id,
           u1.username as participant1_username, u1.name as participant1_name,
           u2.username as participant2_username, u2.name as participant2_name,
           COALESCE(unread.count, 0) as unread_count
    FROM conversations c
    LEFT JOIN messages lm ON c.last_message_id = lm.id
    JOIN users u1 ON c.participant1_id = u1.id
    JOIN users u2 ON c.participant2_id = u2.id
    LEFT JOIN (
      SELECT m.conversation_id, COUNT() as count
      FROM messages m
      LEFT JOIN message_status ms ON m.id = ms.message_id AND ms.user_id = ?
      WHERE m.recipient_id = ? AND (ms.is_read IS NULL OR ms.is_read = false)
        AND m.is_deleted = false
      GROUP BY m.conversation_id
    ) unread ON c.id = unread.conversation_id
    WHERE (c.participant1_id = ? OR c.participant2_id = ?)
    ORDER BY c.updatedAt DESC
    LIMIT ? OFFSET ?
  `,
  getUnreadCount: `
    SELECT COUNT() as count
    FROM messages m
    LEFT JOIN message_status ms ON m.id = ms.message_id AND ms.user_id = ?
    WHERE m.recipient_id = ? AND (ms.is_read IS NULL OR ms.is_read = false)
      AND m.is_deleted = false
  `,
  searchMessages: `
    SELECT m., 
           u1.username as sender_username, u1.name as sender_name,
           u2.username as recipient_username, u2.name as recipient_name,
           c.participant1_id, c.participant2_id,
           MATCH(m.content) AGAINST(? IN NATURAL LANGUAGE MODE) as relevance
    FROM messages m
    JOIN conversations c ON m.conversation_id = c.id
    JOIN users u1 ON m.sender_id = u1.id
    JOIN users u2 ON m.recipient_id = u2.id
    WHERE (c.participant1_id = ? OR c.participant2_id = ?)
      AND m.is_deleted = false
      AND MATCH(m.content) AGAINST(? IN NATURAL LANGUAGE MODE)
    ORDER BY relevance DESC, m.createdAt DESC
    LIMIT ? OFFSET ?
  `,
  bulkUpdateReadStatus: `
    INSERT INTO message_status (message_id, user_id, is_read, read_at, status, createdAt, updatedAt)
    VALUES ?
    ON DUPLICATE KEY UPDATE
      is_read = VALUES(is_read),
      read_at = VALUES(read_at),
      updatedAt = VALUES(updatedAt)
  `,
} as const;

// Optimizer
export class DatabaseOptimizer {
  private sequelize: any; private queryInterface: any;
  constructor(sequelize: any) { this.sequelize = sequelize; this.queryInterface = sequelize.getQueryInterface(); }

  async createOptimalIndexes(): Promise<void> {
    logger.info("Starting database index optimization...");
    let createdCount = 0, skippedCount = 0;
    for (const [tableName, indexes] of Object.entries(MESSAGING_INDEXES)) {
      for (const indexConfig of indexes) {
        try { await this.createIndex(tableName, indexConfig); createdCount++; logger.info(`Created index: ${indexConfig.name} on ${tableName}`); }
        catch (error: any) {
          if (error?.message?.includes("already exists")) { skippedCount++; logger.debug(`Index already exists: ${indexConfig.name}`); }
          else { logger.error(`Failed to create index ${indexConfig.name}:`, error); }
        }
      }
    }
    logger.info(`Index optimization completed. Created: ${createdCount}, Skipped: ${skippedCount}`);
  }

  async createIndex(tableName: string, indexConfig: IndexConfig): Promise<void> {
    const options: any = { name: indexConfig.name, fields: indexConfig.fields, type: indexConfig.type || "BTREE" };
    if (indexConfig.unique) options.unique = true;
    await this.queryInterface.addIndex(tableName, options);
  }

  async analyzeTableStats(): Promise<any> {
    const tables = ["messages", "conversations", "message_status", "users"]; const stats: any = {};
    for (const table of tables) {
      try {
        const [results]: any = await this.sequelize.query(`SELECT COUNT() as row_count, AVG(LENGTH(CONCAT_WS('', *))) as avg_row_size FROM ${table}`);
        const [indexResults]: any = await this.sequelize.query(`SHOW INDEX FROM ${table}`);
        stats[table] = {
          rowCount: results?.[0]?.row_count,
          avgRowSize: results?.[0]?.avg_row_size,
          indexes: indexResults?.map((idx: any) => ({ name: idx.Key_name, column: idx.Column_name, unique: idx.Non_unique === 0, type: idx.Index_type })) || [],
        };
      } catch (error: any) { logger.error(`Error analyzing table ${table}:`, error); stats[table] = { error: error.message }; }
    }
    return stats;
  }

  async explainQuery(query: string, params: any[] = []): Promise<any> {
    try { const [results]: any = await this.sequelize.query(`EXPLAIN ${query}`, { replacements: params }); return results; }
    catch (error: any) { logger.error("Error explaining query:", error); throw error; }
  }

  async optimizeTables(): Promise<void> {
    const tables = ["messages", "conversations", "message_status"]; for (const table of tables) {
      try { await this.sequelize.query(`OPTIMIZE TABLE ${table}`); logger.info(`Optimized table: ${table}`); }
      catch (error: any) { logger.error(`Error optimizing table ${table}:`, error); }
    }
  }

  async getSlowQueryRecommendations(): Promise<any[]> {
    const recommendations: any[] = []; const foreignKeys = [
      { table: "messages", column: "conversation_id" }, { table: "messages", column: "sender_id" }, { table: "messages", column: "recipient_id" },
      { table: "message_status", column: "message_id" }, { table: "message_status", column: "user_id" },
      { table: "conversations", column: "participant1_id" }, { table: "conversations", column: "participant2_id" },
    ];
    for (const fk of foreignKeys) { const hasIndex = await this.checkIndexExists(fk.table, fk.column); if (!hasIndex) recommendations.push({ type: "missing_index", table: fk.table, column: fk.column, recommendation: `Add index on ${fk.table}.${fk.column} for better join performance` }); }
    return recommendations;
  }

  async checkIndexExists(tableName: string, columnName: string): Promise<boolean> {
    try { const [results]: any = await this.sequelize.query(`SHOW INDEX FROM ${tableName} WHERE Column_name = ?`, { replacements: [columnName] }); return (results?.length || 0) > 0; }
    catch (error: any) { logger.error(`Error checking index for ${tableName}.${columnName}:`, error); return false; }
  }

  async generatePerformanceReport(): Promise<any> {
    const report: any = { timestamp: new Date().toISOString(), tableStats: await this.analyzeTableStats(), recommendations: await this.getSlowQueryRecommendations(), indexStatus: {} };
    for (const [tableName, indexes] of Object.entries(MESSAGING_INDEXES)) {
      (report.indexStatus as any)[tableName] = [];
      for (const indexConfig of indexes) {
        const exists = await this.checkIndexExists(tableName, indexConfig.fields[0]);
        (report.indexStatus as any)[tableName].push({ name: indexConfig.name, exists, description: indexConfig.description });
      }
    }
    return report;
  }
}

// Simple in-memory query cache
export class QueryCache {
  private cache = new Map<string, { data: any; expires: number; created: number }>();
  private ttl: number; private maxSize: number; private stats = { hits: 0, misses: 0, sets: 0, evictions: 0 };
  private cleanupInterval: any;
  constructor(options: { ttl?: number; maxSize?: number } = {}) {
    this.ttl = options.ttl ?? 300000; this.maxSize = options.maxSize ?? 1000;
    this.cleanupInterval = setInterval(() => this.cleanup(), 60000);
  }
  get(key: string) { const item = this.cache.get(key); if (!item) { this.stats.misses++; return null; } if (Date.now() > item.expires) { this.cache.delete(key); this.stats.misses++; return null; } this.stats.hits++; return item.data; }
  set(key: string, data: any, customTtl: number | null = null) {
    if (this.cache.size >= this.maxSize) { const firstKey = this.cache.keys().next().value as string | undefined; if (firstKey) { this.cache.delete(firstKey); this.stats.evictions++; } }
    const ttl = customTtl ?? this.ttl; this.cache.set(key, { data, expires: Date.now() + ttl, created: Date.now() }); this.stats.sets++;
  }
  cleanup() { const now = Date.now(); let cleaned = 0; for (const [key, item] of this.cache.entries()) { if (now > item.expires) { this.cache.delete(key); cleaned++; } } if (cleaned > 0) logger.debug(`Cleaned ${cleaned} expired cache entries`); }
  getStats() { const hitRate = this.stats.hits / (this.stats.hits + this.stats.misses) || 0; return { ...this.stats, hitRate: Math.round(hitRate * 100) / 100, size: this.cache.size, maxSize: this.maxSize }; }
  clear() { this.cache.clear(); }
  shutdown() { if (this.cleanupInterval) clearInterval(this.cleanupInterval); this.clear(); }
}

export const queryCache = new QueryCache({ ttl: 300000, maxSize: 1000 });

export default { DatabaseOptimizer, QueryCache, queryCache, MESSAGING_INDEXES, OPTIMIZED_QUERIES };

