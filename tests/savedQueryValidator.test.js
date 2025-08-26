import { jest } from '@jest/globals';
import { 
  validateCreateSavedQuery,
  validateUpdateSavedQuery,
  validateGetSavedQueries,
  validateSavedQueryId,
  validateBulkDelete
} from '../src/validators/savedQueryValidator.js';

describe('SavedQuery Validators', () => {
  describe('Validation rule arrays', () => {
    test('validateCreateSavedQuery should be an array of validation rules', () => {
      expect(Array.isArray(validateCreateSavedQuery)).toBe(true);
      expect(validateCreateSavedQuery.length).toBeGreaterThan(0);
      
      // Each item should be a validation middleware function
      validateCreateSavedQuery.forEach(validator => {
        expect(typeof validator).toBe('function');
      });
    });

    test('validateUpdateSavedQuery should be an array of validation rules', () => {
      expect(Array.isArray(validateUpdateSavedQuery)).toBe(true);
      expect(validateUpdateSavedQuery.length).toBeGreaterThan(0);
      
      validateUpdateSavedQuery.forEach(validator => {
        expect(typeof validator).toBe('function');
      });
    });

    test('validateGetSavedQueries should be an array of validation rules', () => {
      expect(Array.isArray(validateGetSavedQueries)).toBe(true);
      expect(validateGetSavedQueries.length).toBeGreaterThan(0);
      
      validateGetSavedQueries.forEach(validator => {
        expect(typeof validator).toBe('function');
      });
    });

    test('validateSavedQueryId should be an array of validation rules', () => {
      expect(Array.isArray(validateSavedQueryId)).toBe(true);
      expect(validateSavedQueryId.length).toBeGreaterThan(0);
      
      validateSavedQueryId.forEach(validator => {
        expect(typeof validator).toBe('function');
      });
    });

    test('validateBulkDelete should be an array of validation rules', () => {
      expect(Array.isArray(validateBulkDelete)).toBe(true);
      expect(validateBulkDelete.length).toBeGreaterThan(0);
      
      validateBulkDelete.forEach(validator => {
        expect(typeof validator).toBe('function');
      });
    });
  });

  describe('Validator structure', () => {
    test('should export all required validators', () => {
      expect(validateCreateSavedQuery).toBeDefined();
      expect(validateUpdateSavedQuery).toBeDefined();
      expect(validateGetSavedQueries).toBeDefined();
      expect(validateSavedQueryId).toBeDefined();
      expect(validateBulkDelete).toBeDefined();
    });

    test('create validator should have more rules than update validator', () => {
      // Create should have more validation rules since it requires all fields
      expect(validateCreateSavedQuery.length).toBeGreaterThan(validateUpdateSavedQuery.length);
    });

    test('validators should be properly structured for express-validator', () => {
      // Each validator should be a function that can be used as middleware
      const allValidators = [
        ...validateCreateSavedQuery,
        ...validateUpdateSavedQuery,
        ...validateGetSavedQueries,
        ...validateSavedQueryId,
        ...validateBulkDelete
      ];

      allValidators.forEach(validator => {
        expect(typeof validator).toBe('function');
        // Express-validator middleware functions typically have a length of 3 (req, res, next)
        // or are validation chain objects with specific properties
        expect(validator.length === 3 || typeof validator.run === 'function').toBe(true);
      });
    });
  });
});