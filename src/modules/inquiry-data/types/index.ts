/**
 * Type definitions for inquiry-data module
 */

export interface QueryExecutionOptions {
  format: 'json' | 'csv' | 'excel';
  page?: number;
  pageSize?: number;
}

export interface ValidationResult {
  isValid: boolean;
  error?: string;
}

export interface RbacCondition {
  clause?: string;
  error?: string;
}

export interface PagedResult {
  data: any[];
  columns: string[];
  totalCount: number;
  executionTime: number;
}

export interface QueryResult {
  data: any[];
  columns: string[];
  executionTime: number;
}

export interface User {
  id: string;
  role: string;
  kd_kanwil?: string;
  kdkanwil?: string;
  kdKanwil?: string;
  kd_kppn?: string;
  kdkppn?: string;
  kdKppn?: string;
}

export interface ConversionInfo {
  hasConvert: boolean;
  hasIfnull: boolean;
  hasDateFormat: boolean;
  hasGroupConcat: boolean;
  hasMysqlLimit: boolean;
}
