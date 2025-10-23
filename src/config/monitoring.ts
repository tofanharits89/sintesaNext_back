/**
 * Monitoring Configuration
 * Centralized settings for all monitoring components
 */

export interface MonitoringConfig {
  enabled: boolean;
  collectionInterval: number;
  retentionPeriod: string;
  storage: "memory" | "redis" | "file";
  thresholds: {
    cpu: { warning: number; critical: number };
    memory: { warning: number; critical: number };
    disk: { warning: number; critical: number };
    responseTime: { warning: number; critical: number };
    hitRate: { warning: number; critical: number };
    temperature: { warning: number; critical: number };
  };
  alerts: {
    enabled: boolean;
    email: boolean;
    webhook: boolean;
    webhookUrl?: string;
    emailRecipients?: string[];
  };
  history: {
    maxDataPoints: number;
    cleanupInterval: number;
  };
  performance: {
    slowRequestThreshold: number;
    memoryUsageThreshold: number;
    connectionThreshold: number;
  };
  features: {
    compressionTracking: boolean;
    systemMonitoring: boolean;
    historicalData: boolean;
    realTimeMetrics: boolean;
    userActivityTracking: boolean;
  };
}

export const monitoringConfig: MonitoringConfig = {
  // Enable/disable monitoring system
  enabled: process.env.MONITORING_ENABLED === "true",

  // Data collection interval in milliseconds
  collectionInterval: parseInt(process.env.MONITORING_COLLECTION_INTERVAL || "30000"), // 30 seconds

  // How long to retain historical data
  retentionPeriod: process.env.MONITORING_RETENTION_PERIOD || "7d",

  // Storage backend for historical data
  storage: (process.env.MONITORING_STORAGE as "memory" | "redis" | "file") || "memory",

  // Performance thresholds for alerts
  thresholds: {
    cpu: {
      warning: parseFloat(process.env.MONITORING_CPU_WARNING || "70"),
      critical: parseFloat(process.env.MONITORING_CPU_CRITICAL || "90"),
    },
    memory: {
      warning: parseFloat(process.env.MONITORING_MEMORY_WARNING || "80"),
      critical: parseFloat(process.env.MONITORING_MEMORY_CRITICAL || "95"),
    },
    disk: {
      warning: parseFloat(process.env.MONITORING_DISK_WARNING || "85"),
      critical: parseFloat(process.env.MONITORING_DISK_CRITICAL || "95"),
    },
    responseTime: {
      warning: parseFloat(process.env.MONITORING_RESPONSE_TIME_WARNING || "1000"), // 1 second
      critical: parseFloat(process.env.MONITORING_RESPONSE_TIME_CRITICAL || "3000"), // 3 seconds
    },
    hitRate: {
      warning: parseFloat(process.env.MONITORING_HIT_RATE_WARNING || "80"),
      critical: parseFloat(process.env.MONITORING_HIT_RATE_CRITICAL || "60"),
    },
    temperature: {
      warning: parseFloat(process.env.MONITORING_TEMPERATURE_WARNING || "70"), // Celsius
      critical: parseFloat(process.env.MONITORING_TEMPERATURE_CRITICAL || "85"), // Celsius
    },
  },

  // Alert configuration
  alerts: {
    enabled: process.env.MONITORING_ALERTS_ENABLED === "true",
    email: process.env.MONITORING_EMAIL_ALERTS === "true",
    webhook: process.env.MONITORING_WEBHOOK_ALERTS === "true",
    webhookUrl: process.env.MONITORING_WEBHOOK_URL,
    emailRecipients: process.env.MONITORING_EMAIL_RECIPIENTS?.split(","),
  },

  // Data retention settings
  history: {
    maxDataPoints: parseInt(process.env.MONITORING_MAX_DATA_POINTS || "10080"), // 7 days of 1-minute data
    cleanupInterval: parseInt(process.env.MONITORING_CLEANUP_INTERVAL || "3600000"), // 1 hour
  },

  // Performance monitoring settings
  performance: {
    slowRequestThreshold: parseInt(process.env.MONITORING_SLOW_REQUEST_THRESHOLD || "1000"), // 1 second
    memoryUsageThreshold: parseFloat(process.env.MONITORING_MEMORY_USAGE_THRESHOLD || "90"), // 90%
    connectionThreshold: parseInt(process.env.MONITORING_CONNECTION_THRESHOLD || "100"), // 100 connections
  },

  // Feature flags
  features: {
    compressionTracking: process.env.MONITORING_COMPRESSION_TRACKING !== "false",
    systemMonitoring: process.env.MONITORING_SYSTEM_MONITORING !== "false",
    historicalData: process.env.MONITORING_HISTORICAL_DATA !== "false",
    realTimeMetrics: process.env.MONITORING_REAL_TIME_METRICS !== "false",
    userActivityTracking: process.env.MONITORING_USER_ACTIVITY_TRACKING === "true",
  },
};

/**
 * Environment-specific configurations
 */
export const getEnvironmentConfig = (): Partial<MonitoringConfig> => {
  const env = process.env.NODE_ENV || "development";

  switch (env) {
    case "production":
      return {
        collectionInterval: 30000, // 30 seconds
        storage: "redis",
        thresholds: {
          cpu: { warning: 75, critical: 90 },
          memory: { warning: 85, critical: 95 },
          disk: { warning: 80, critical: 95 },
          responseTime: { warning: 800, critical: 2000 },
          hitRate: { warning: 85, critical: 70 },
          temperature: { warning: 75, critical: 85 },
        },
        alerts: {
          enabled: true,
          email: true,
          webhook: true,
        },
      };

    case "staging":
      return {
        collectionInterval: 60000, // 1 minute
        storage: "memory",
        thresholds: {
          cpu: { warning: 80, critical: 95 },
          memory: { warning: 85, critical: 95 },
          disk: { warning: 85, critical: 95 },
          responseTime: { warning: 1500, critical: 3000 },
          hitRate: { warning: 75, critical: 50 },
          temperature: { warning: 80, critical: 90 },
        },
        alerts: {
          enabled: true,
          email: false,
          webhook: false,
        },
      };

    case "development":
    default:
      return {
        collectionInterval: 60000, // 1 minute
        storage: "memory",
        thresholds: {
          cpu: { warning: 85, critical: 95 },
          memory: { warning: 90, critical: 95 },
          disk: { warning: 90, critical: 95 },
          responseTime: { warning: 2000, critical: 5000 },
          hitRate: { warning: 80, critical: 60 },
          temperature: { warning: 85, critical: 95 },
        },
        alerts: {
          enabled: false,
          email: false,
          webhook: false,
        },
        features: {
          compressionTracking: true,
          systemMonitoring: true,
          historicalData: true,
          realTimeMetrics: true,
          userActivityTracking: false, // Disabled in development
        },
      };
  }
};

/**
 * Apply environment-specific overrides
 * IMPORTANT: Environment variables take precedence over defaults
 */
export const applyEnvironmentConfig = (): MonitoringConfig => {
  const envConfig = getEnvironmentConfig();
  
  // Start with environment defaults
  const baseConfig = {
    ...monitoringConfig,
    ...envConfig,
    thresholds: {
      ...monitoringConfig.thresholds,
      ...envConfig.thresholds,
    },
    features: {
      ...monitoringConfig.features,
      ...envConfig.features,
    },
  };
  
  // Override alerts with explicit environment variables if set
  // This ensures .env.production settings take precedence
  const alerts = {
    ...baseConfig.alerts,
    ...envConfig.alerts,
  };
  
  // If explicit env vars are set, they override environment defaults
  if (process.env.MONITORING_ALERTS_ENABLED !== undefined) {
    alerts.enabled = process.env.MONITORING_ALERTS_ENABLED === "true";
  }
  if (process.env.MONITORING_EMAIL_ALERTS !== undefined) {
    alerts.email = process.env.MONITORING_EMAIL_ALERTS === "true";
  }
  if (process.env.MONITORING_WEBHOOK_ALERTS !== undefined) {
    alerts.webhook = process.env.MONITORING_WEBHOOK_ALERTS === "true";
  }
  
  return {
    ...baseConfig,
    alerts,
  };
};

/**
 * Validate monitoring configuration
 */
export const validateMonitoringConfig = (config: MonitoringConfig): string[] => {
  const errors: string[] = [];

  // Validate collection interval
  if (config.collectionInterval < 5000) {
    errors.push("Collection interval must be at least 5000ms (5 seconds)");
  }

  // Validate thresholds
  Object.entries(config.thresholds).forEach(([key, threshold]) => {
    // For hitRate, higher is better, so warning should be > critical
    if (key === "hitRate") {
      if (threshold.warning <= threshold.critical) {
        errors.push(
          `${key} warning threshold (${threshold.warning}) must be greater than critical threshold (${threshold.critical})`,
        );
      }
    } else {
      // For other metrics, lower is better, so warning should be < critical
      if (threshold.warning >= threshold.critical) {
        errors.push(
          `${key} warning threshold (${threshold.warning}) must be less than critical threshold (${threshold.critical})`,
        );
      }
    }
    // Skip percentage validation for responseTime as it's in milliseconds
    if (key !== "responseTime" && (threshold.warning < 0 || threshold.critical > 100)) {
      errors.push(`${key} thresholds must be between 0 and 100`);
    }
  });

  // Validate performance thresholds
  if (config.performance.slowRequestThreshold < 100) {
    errors.push("Slow request threshold must be at least 100ms");
  }

  if (
    config.performance.memoryUsageThreshold < 50 ||
    config.performance.memoryUsageThreshold > 100
  ) {
    errors.push("Memory usage threshold must be between 50% and 100%");
  }

  // Validate webhook URL if webhook alerts are enabled
  if (config.alerts.webhook && !config.alerts.webhookUrl) {
    errors.push("Webhook URL is required when webhook alerts are enabled");
  }

  // Validate email recipients if email alerts are enabled
  if (
    config.alerts.email &&
    (!config.alerts.emailRecipients || config.alerts.emailRecipients.length === 0)
  ) {
    errors.push("Email recipients are required when email alerts are enabled");
  }

  return errors;
};

/**
 * Get final monitoring configuration with validation
 */
export const getMonitoringConfig = (): MonitoringConfig => {
  const config = applyEnvironmentConfig();
  const errors = validateMonitoringConfig(config);

  if (errors.length > 0) {
    throw new Error(`Invalid monitoring configuration:\n${errors.join("\n")}`);
  }

  return config;
};

/**
 * Time range configurations for historical data
 */
export const TIME_RANGES = {
  "1h": { label: "Last Hour", minutes: 60 },
  "6h": { label: "Last 6 Hours", minutes: 360 },
  "24h": { label: "Last 24 Hours", minutes: 1440 },
  "7d": { label: "Last 7 Days", minutes: 10080 },
  "30d": { label: "Last 30 Days", minutes: 43200 },
} as const;

export type TimeRangeKey = keyof typeof TIME_RANGES;

/**
 * API endpoint configurations
 */
export const API_ENDPOINTS = {
  compression: "/compression-stats",
  health: "/health",
  realtime: "/realtime",
  historical: "/historical",
  userActivity: "/user-activity",
  status: "/status",
} as const;

/**
 * Export default configuration
 */
export default getMonitoringConfig();
