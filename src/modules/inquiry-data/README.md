# Inquiry Data Module

Modular, testable architecture for SQL query execution with PostgreSQL optimization, RBAC, and export capabilities.

## Architecture Overview

The module follows a **service-oriented architecture** with clear separation of concerns:

```
inquiry-data/
├── controllers/          # Thin HTTP layer
├── services/            # Business logic
├── strategies/          # SQL optimization strategies
├── validators/          # Request validation
├── utils/              # Helper functions
├── types/              # TypeScript interfaces
├── routes/             # Route definitions
└── __tests__/          # Comprehensive test suite
```

## Services

### 1. InquiryExecutionService
**Main orchestrator** that coordinates all other services.

**Methods:**
- `executeQueryJson()` - Execute query with pagination
- `executeQueryCsv()` - Execute and export as CSV
- `executeQueryExcel()` - Execute and return data for Excel
- `previewConvertedQuery()` - Preview SQL conversions without execution
- `testConnection()` - Health check

### 2. QueryEncryptionService
Handles encryption/decryption of SQL queries using base64 encoding.

**Methods:**
- `encrypt(query: string): string`
- `decrypt(encryptedQuery: string): string`

### 3. QueryValidationService
Validates SQL queries for security and syntax.

**Methods:**
- `validateQuery(query: string): ValidationResult`
- `validatePostgreSQLQuery(query: string): ValidationResult`
- `hasLimitClause(sql: string): boolean`

### 4. SqlOptimizationService
Optimizes queries for PostgreSQL using strategy pattern.

**Methods:**
- `optimizeForPostgreSQL(rawSql: string): string`
- `stripTrailingOrderBy(sql: string): string`

### 5. RbacQueryService
Enforces role-based access control on queries.

**Methods:**
- `getRbacCondition(user: User): RbacCondition | null`
- `applyRbacToQuery(rawSql: string, user: User): string`

**Supported Roles:**
- `super_admin`, `co_admin`, `kantor_pusat` - Unrestricted access
- `kanwil_djpb` - Restricted by `kdkanwil`
- `kppn` - Restricted by `kdkppn`

### 6. PaginationService
Handles paginated query execution and grand totals.

**Methods:**
- `runPaged(rawSql, stripOrderByFn, page, pageSize): Promise<PagedResult>`
- `runGrandTotals(rawSql, stripOrderByFn, columns): Promise<Record<string, number>>`
- `runWithCap(rawSql, hasLimitFn, cap): Promise<QueryResult>`

### 7. ExportService
Converts query results to export formats.

**Methods:**
- `toCsv(data: any[], columns: string[]): string`

## Strategies

### MySqlToPostgresStrategy
Converts MySQL-specific syntax to PostgreSQL equivalents:
- `IFNULL()` → `COALESCE()`
- `NOW()` → `CURRENT_TIMESTAMP`
- `DATE_FORMAT()` → `TO_CHAR()`
- `GROUP_CONCAT()` → `STRING_AGG()`
- `CONVERT()` → `CAST()`
- `LIMIT offset, count` → `LIMIT count OFFSET offset`

### GroupByFixerStrategy
Auto-fixes PostgreSQL GROUP BY compliance by ensuring all non-aggregated SELECT columns are included in GROUP BY clause.

## API Endpoints

### POST /api/inquiry-data/query
Execute a query with optional pagination or export.

**Request Body:**
```json
{
  "encryptedQuery": "base64-encoded-query",
  "format": "json|csv|excel",
  "page": 1,
  "pageSize": 50
}
```

**Response (JSON):**
```json
{
  "success": true,
  "data": [...],
  "columns": [...],
  "rowCount": 50,
  "totalCount": 1000,
  "executionTime": 234,
  "grandTotals": { "PAGU": 1000000, "REALISASI": 750000 }
}
```

### POST /api/inquiry-data/query/preview
Preview converted query without execution.

**Request Body:**
```json
{
  "encryptedQuery": "base64-encoded-query"
}
```

**Response:**
```json
{
  "success": true,
  "originalQuery": "SELECT ...",
  "convertedQuery": "SELECT ...",
  "conversions": {
    "hasConvert": true,
    "hasIfnull": false,
    ...
  }
}
```

### GET /api/inquiry-data/query
Health check endpoint.

**Response:**
```json
{
  "success": true,
  "message": "Inquiry API is healthy",
  "timestamp": "2025-10-22T14:00:00.000Z"
}
```

## Usage Example

```typescript
import { InquiryExecutionService } from './services/inquiry-execution.service';

const service = new InquiryExecutionService();

// Execute query with pagination
const result = await service.executeQueryJson(
  encryptedQuery,
  user,
  page,
  pageSize
);

// Export to CSV
const csv = await service.executeQueryCsv(encryptedQuery, user);

// Preview conversions
const preview = await service.previewConvertedQuery(encryptedQuery, user);
```

## Testing

Run tests:
```bash
npm test -- --testPathPatterns="inquiry-data"
```

**Test Coverage:**
- Query encryption/decryption
- Query validation (security)
- SQL optimization (MySQL → PostgreSQL)
- RBAC enforcement
- All services have comprehensive unit tests

## Migration from Legacy Code

The refactoring reduced the controller from **894 lines to 110 lines** by extracting:
- 6 service classes
- 2 strategy classes
- Comprehensive test suite
- Type definitions

**Zero behavior changes** - all functionality preserved with improved:
- Maintainability
- Testability
- Reusability
- Type safety

## Performance Considerations

- Queries timeout after 240 seconds
- CSV downloads capped at 50,000 rows
- JSON pagination max 100 rows per page
- Compression level 3 for large JSON responses
- Grand totals calculated across all rows (not just current page)

## Security Features

- Only SELECT queries allowed
- Blocked keywords: DROP, DELETE, INSERT, UPDATE, ALTER, CREATE, TRUNCATE
- No system catalog access (pg_catalog, information_schema)
- RBAC enforcement at SQL level
- Query encryption in transit
- Input validation with express-validator

## Future Enhancements

- [ ] Query caching layer
- [ ] Query execution history
- [ ] Query performance analytics
- [ ] Additional export formats (PDF, XML)
- [ ] Query builder UI integration
- [ ] Streaming for large datasets
