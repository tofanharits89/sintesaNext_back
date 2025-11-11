# Saved Queries System - Testing Documentation

This directory contains comprehensive tests for the Saved Queries System, covering unit tests, integration tests, and end-to-end tests.

## Test Structure

### Backend Tests

#### Unit Tests

- **`savedQueryModel.test.js`** - Tests for the SavedQuery Sequelize model
  - Model creation and validation
  - Field constraints and data types
  - Associations with User model
  - JSON field handling
  - Database operations

- **`savedQueryService.test.js`** - Tests for the SavedQueryService class
  - CRUD operations (Create, Read, Update, Delete)
  - Pagination and search functionality
  - Bulk operations
  - User isolation
  - Error handling

- **`savedQueryController.test.js`** - Tests for the SavedQueryController
  - API endpoint responses
  - Request validation
  - Error handling and status codes
  - Authentication integration

- **`savedQueryMiddleware.test.js`** - Tests for authentication and validation middleware
  - Request validation
  - User authentication
  - Query ownership verification

- **`savedQueryValidator.test.js`** - Tests for express-validator validation rules
  - Input validation rules
  - Error message formatting

#### Integration Tests

- **`savedQueryIntegration.test.js`** - Full workflow integration tests
  - Complete CRUD workflows
  - User isolation testing
  - Bulk operations
  - Search and pagination
  - Authentication and authorization
  - Error scenarios

#### End-to-End Tests

- **`savedQueryE2E.test.js`** - Complete user journey tests
  - Full user workflows from creation to management
  - Complex query scenarios
  - Performance testing
  - Data consistency verification
  - Error recovery testing

### Frontend Tests

#### Component Tests

- **`query-management.test.tsx`** - Tests for the QueryManagement component
- **`query-list-item.test.tsx`** - Tests for the QueryListItem component

#### Hook Tests

- **`use-saved-queries.test.ts`** - Tests for the useSavedQueries custom hook

#### API Service Tests

- **`saved-queries-api.test.ts`** - Tests for the API service layer

## Running Tests

### Backend Tests

```bash
# Run all saved query tests
npm run test:saved-queries

# Run only unit tests
npm run test:unit

# Run only integration tests
npm run test:integration

# Run only end-to-end tests
npm run test:e2e

# Run with coverage report
npm run test:coverage

# Run specific test file
npm test -- --testPathPattern="savedQueryModel"

# Run tests in watch mode
npm test -- --watch
```

### Frontend Tests

```bash
# Run all frontend tests
npm test

# Run tests in watch mode
npm run test:ui

# Run tests once
npm run test:run

# Run with coverage
npm run test:coverage
```

## Test Configuration

### Backend Configuration

- **`jest.config.js`** - Jest configuration with coverage thresholds
- **`tests/setup.js`** - Global test setup and utilities

### Frontend Configuration

- **`vitest.config.ts`** - Vitest configuration for React components
- **`src/test-setup.ts`** - Frontend test setup and mocks

## Coverage Requirements

### Global Coverage Thresholds

- **Branches**: 80%
- **Functions**: 80%
- **Lines**: 80%
- **Statements**: 80%

### Component-Specific Thresholds

- **SavedQueryService**: 90% (all metrics)
- **SavedQueryController**: 85% (all metrics)
- **SavedQuery Middleware**: 85% (all metrics)

## Test Data Management

### Database Setup

- Tests use the existing test database
- Each test suite cleans up after itself
- Tests run in isolation to prevent interference

### Test Users

- Uses existing test users from the database
- User IDs: `39469013-df11-4d72-9f9c-6caa89fb70e5` (primary test user)
- User IDs: `51bf1410-d592-4ec0-b5a5-ce1bbb6e20ab` (secondary test user)

### Test Data Cleanup

- `afterEach` hooks clean up test data
- `beforeEach` hooks ensure clean state
- Unique names using timestamps prevent conflicts

## Test Utilities

### Backend Utilities (`tests/setup.js`)

- `createTestQueryData()` - Helper to create test query data
- `createTestUserData()` - Helper to create test user data
- `wait(ms)` - Helper for async operations
- `uniqueName(prefix)` - Helper to generate unique names

### Frontend Utilities (`src/test-setup.ts`)

- `createMockSavedQuery()` - Helper to create mock saved queries
- `createMockPagination()` - Helper to create mock pagination data
- `mockFetchResponse()` - Helper to mock API responses
- `mockFetchError()` - Helper to mock API errors

## Best Practices

### Test Organization

- Group related tests using `describe` blocks
- Use descriptive test names that explain the expected behavior
- Follow the Arrange-Act-Assert pattern

### Data Management

- Always clean up test data after each test
- Use unique identifiers to prevent test interference
- Mock external dependencies appropriately

### Error Testing

- Test both success and failure scenarios
- Verify error messages and status codes
- Test edge cases and boundary conditions

### Performance Testing

- Include performance assertions for critical operations
- Test with realistic data volumes
- Monitor test execution times

## Debugging Tests

### Common Issues

1. **Database Connection**: Ensure test database is running
2. **Test Isolation**: Check for data cleanup issues
3. **Timing Issues**: Use proper async/await patterns
4. **Mock Issues**: Verify mocks are properly reset

### Debug Commands

```bash
# Run tests with verbose output
npm test -- --verbose

# Run tests with debug information
npm test -- --detectOpenHandles

# Run specific test with debugging
npm test -- --testNamePattern="should create a saved query"
```

## Continuous Integration

### GitHub Actions

Tests are configured to run automatically on:

- Pull requests
- Pushes to main branch
- Scheduled runs (daily)

### Coverage Reports

- Coverage reports are generated automatically
- Reports are uploaded to coverage services
- Minimum coverage thresholds must be met

## Contributing

When adding new features to the saved queries system:

1. **Write tests first** (TDD approach)
2. **Ensure all test types are covered** (unit, integration, e2e)
3. **Maintain coverage thresholds**
4. **Update documentation** as needed
5. **Run full test suite** before submitting PR

## Troubleshooting

### Common Test Failures

1. **Unique Constraint Violations**
   - Use unique names with timestamps
   - Ensure proper cleanup between tests

2. **Authentication Failures**
   - Check session creation and validation
   - Verify user exists in test database

3. **Database Connection Issues**
   - Ensure test database is running
   - Check connection configuration

4. **Timing Issues**
   - Use proper async/await patterns
   - Add appropriate delays for database operations

### Getting Help

If you encounter issues with the tests:

1. Check the test output for specific error messages
2. Review the test setup and configuration
3. Ensure all dependencies are installed
4. Check the database state and connectivity
5. Consult the team for complex issues

## Test Metrics

The test suite provides comprehensive metrics:

- **Total Tests**: 177+ tests across all categories
- **Coverage**: 80%+ across all components
- **Performance**: Sub-second execution for most tests
- **Reliability**: Consistent results across environments
