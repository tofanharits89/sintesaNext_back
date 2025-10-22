import { EventEmitter } from "events";

export interface RequestMetrics {
  endpoint: string;
  method: string;
  statusCode: number;
  responseTime: number;
  timestamp: Date;
  userAgent?: string;
  ip?: string;
  userId?: string;
}

export interface AppMetrics {
  activeConnections: number;
  peakConnections: number;
  requestsPerSecond: number;
  totalRequests: number;
  averageResponseTime: number;
  errorRate: number;
  uptime: number;
  memoryUsage: number;
  cpuUsage: number;
  timestamp: Date;
}

export interface EndpointMetrics {
  endpoint: string;
  method: string;
  requestCount: number;
  averageResponseTime: number;
  p95ResponseTime: number;
  p99ResponseTime: number;
  errorRate: number;
  lastAccessed: Date;
}

export class MetricsService extends EventEmitter {
  private requestHistory: RequestMetrics[] = [];
  private activeConnections = 0;
  private peakConnections = 0;
  private maxHistorySize = 10000;
  private requestCountsBySecond = new Map<number, number>();
  private cleanupInterval: NodeJS.Timeout | null = null;
  private startTime: Date = new Date();

  constructor() {
    super();
    this.startCleanup();
  }

  /**
   * Track a new request
   */
  trackRequest(
    endpoint: string,
    method: string,
    statusCode: number,
    responseTime: number,
    userAgent?: string,
    ip?: string,
    userId?: string,
  ): void {
    const request: RequestMetrics = {
      endpoint,
      method,
      statusCode,
      responseTime,
      timestamp: new Date(),
      userAgent,
      ip,
      userId,
    };

    this.requestHistory.push(request);
    this.updateRequestsPerSecond();

    // Emit event for real-time monitoring
    this.emit("request:tracked", request);

    // Clean history if too large
    if (this.requestHistory.length > this.maxHistorySize) {
      this.requestHistory.splice(0, this.requestHistory.length - this.maxHistorySize);
    }
  }

  /**
   * Increment active connections
   */
  incrementActiveConnections(): void {
    this.activeConnections++;
    if (this.activeConnections > this.peakConnections) {
      this.peakConnections = this.activeConnections;
    }
    this.emit("connections:updated", this.activeConnections);
  }

  /**
   * Decrement active connections
   */
  decrementActiveConnections(): void {
    this.activeConnections = Math.max(0, this.activeConnections - 1);
    this.emit("connections:updated", this.activeConnections);
  }

  getPeakConnections(): number {
    return this.peakConnections;
  }

  /**
   * Get current active connections
   */
  getActiveConnections(): number {
    return this.activeConnections;
  }

  /**
   * Get requests per second
   */
  getRequestsPerSecond(): number {
    const now = Math.floor(Date.now() / 1000);
    const currentSecond = this.requestCountsBySecond.get(now) || 0;

    // Also consider the last few seconds for smoothing
    let totalRequests = currentSecond;
    for (let i = 1; i <= 4; i++) {
      totalRequests += this.requestCountsBySecond.get(now - i) || 0;
    }

    return totalRequests / 5; // Average over 5 seconds
  }

  /**
   * Get comprehensive application metrics
   */
  async getAppMetrics(): Promise<AppMetrics> {
    const recentRequests = this.getRecentRequests(60000); // Last minute
    const totalRequests = this.requestHistory.length;
    const averageResponseTime = this.calculateAverageResponseTime(recentRequests);
    const errorRate = this.calculateErrorRate(recentRequests);

    const memUsage = process.memoryUsage();
    const memoryUsagePercent = (memUsage.heapUsed / memUsage.heapTotal) * 100;

    return {
      activeConnections: this.activeConnections,
      peakConnections: this.peakConnections,
      requestsPerSecond: this.getRequestsPerSecond(),
      totalRequests,
      averageResponseTime,
      errorRate,
      uptime: Date.now() - this.startTime.getTime(),
      memoryUsage: memoryUsagePercent,
      cpuUsage: 0,
      timestamp: new Date(),
    };
  }

  /**
   * Get metrics by endpoint
   */
  getEndpointMetrics(timeRange: number = 3600000): EndpointMetrics[] {
    const recentRequests = this.getRecentRequests(timeRange);
    const endpointStats = new Map<string, RequestMetrics[]>();

    // Group requests by endpoint and method
    recentRequests.forEach((req) => {
      const key = `${req.method}:${req.endpoint}`;
      if (!endpointStats.has(key)) {
        endpointStats.set(key, []);
      }
      endpointStats.get(key)!.push(req);
    });

    // Calculate metrics for each endpoint
    return Array.from(endpointStats.entries())
      .map(([key, requests]) => {
        const [method, endpoint] = key.split(":");
        const responseTimes = requests.map((r) => r.responseTime).sort((a, b) => a - b);

        return {
          endpoint,
          method,
          requestCount: requests.length,
          averageResponseTime: this.calculateAverage(responseTimes),
          p95ResponseTime: this.calculatePercentile(responseTimes, 95),
          p99ResponseTime: this.calculatePercentile(responseTimes, 99),
          errorRate: this.calculateErrorRate(requests),
          lastAccessed: new Date(Math.max(...requests.map((r) => r.timestamp.getTime()))),
        };
      })
      .sort((a, b) => b.requestCount - a.requestCount);
  }

  /**
   * Get response time trends
   */
  getResponseTimeTrends(minutes: number = 60): Array<{
    timestamp: Date;
    averageResponseTime: number;
    p95ResponseTime: number;
    requestCount: number;
  }> {
    const recentRequests = this.getRecentRequests(minutes * 60 * 1000);
    const timeBuckets = new Map<number, RequestMetrics[]>();

    // Group requests by minute
    recentRequests.forEach((req) => {
      const minute = Math.floor(req.timestamp.getTime() / 60000) * 60000;
      if (!timeBuckets.has(minute)) {
        timeBuckets.set(minute, []);
      }
      timeBuckets.get(minute)!.push(req);
    });

    return Array.from(timeBuckets.entries())
      .map(([timestamp, requests]) => {
        const responseTimes = requests.map((r) => r.responseTime).sort((a, b) => a - b);

        return {
          timestamp: new Date(timestamp),
          averageResponseTime: this.calculateAverage(responseTimes),
          p95ResponseTime: this.calculatePercentile(responseTimes, 95),
          requestCount: requests.length,
        };
      })
      .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  }

  /**
   * Get error rate trends
   */
  getErrorRateTrends(minutes: number = 60): Array<{
    timestamp: Date;
    errorRate: number;
    totalRequests: number;
    errorCount: number;
  }> {
    const recentRequests = this.getRecentRequests(minutes * 60 * 1000);
    const timeBuckets = new Map<number, RequestMetrics[]>();

    // Group requests by minute
    recentRequests.forEach((req) => {
      const minute = Math.floor(req.timestamp.getTime() / 60000) * 60000;
      if (!timeBuckets.has(minute)) {
        timeBuckets.set(minute, []);
      }
      timeBuckets.get(minute)!.push(req);
    });

    return Array.from(timeBuckets.entries())
      .map(([timestamp, requests]) => {
        const errorCount = requests.filter((r) => r.statusCode >= 400).length;

        return {
          timestamp: new Date(timestamp),
          errorRate: requests.length > 0 ? (errorCount / requests.length) * 100 : 0,
          totalRequests: requests.length,
          errorCount,
        };
      })
      .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  }

  /**
   * Get top slowest endpoints
   */
  getSlowestEndpoints(limit: number = 10): Array<{
    endpoint: string;
    method: string;
    averageResponseTime: number;
    requestCount: number;
    p95ResponseTime: number;
  }> {
    return this.getEndpointMetrics()
      .filter((endpoint) => endpoint.requestCount >= 5) // At least 5 requests
      .sort((a, b) => b.averageResponseTime - a.averageResponseTime)
      .slice(0, limit);
  }

  /**
   * Get top busiest endpoints
   */
  getBusiestEndpoints(limit: number = 10): Array<{
    endpoint: string;
    method: string;
    requestCount: number;
    averageResponseTime: number;
    errorRate: number;
  }> {
    return this.getEndpointMetrics()
      .sort((a, b) => b.requestCount - a.requestCount)
      .slice(0, limit);
  }

  /**
   * Get user activity metrics
   */
  getUserActivityMetrics(timeRange: number = 3600000): Array<{
    userId: string;
    requestCount: number;
    averageResponseTime: number;
    lastActivity: Date;
  }> {
    const recentRequests = this.getRecentRequests(timeRange);
    const userStats = new Map<string, RequestMetrics[]>();

    // Group requests by user
    recentRequests.forEach((req) => {
      if (req.userId) {
        if (!userStats.has(req.userId)) {
          userStats.set(req.userId, []);
        }
        userStats.get(req.userId)!.push(req);
      }
    });

    return Array.from(userStats.entries())
      .map(([userId, requests]) => ({
        userId,
        requestCount: requests.length,
        averageResponseTime: this.calculateAverageResponseTime(requests),
        lastActivity: new Date(Math.max(...requests.map((r) => r.timestamp.getTime()))),
      }))
      .sort((a, b) => b.requestCount - a.requestCount);
  }

  /**
   * Clear metrics history
   */
  clearHistory(): void {
    this.requestHistory = [];
    this.requestCountsBySecond.clear();
    this.emit("metrics:history-cleared");
  }

  private getRecentRequests(timeRange: number): RequestMetrics[] {
    const cutoff = new Date(Date.now() - timeRange);
    return this.requestHistory.filter((req) => req.timestamp >= cutoff);
  }

  private updateRequestsPerSecond(): void {
    const now = Math.floor(Date.now() / 1000);
    const currentCount = this.requestCountsBySecond.get(now) || 0;
    this.requestCountsBySecond.set(now, currentCount + 1);

    // Clean old entries (older than 5 minutes)
    const cutoff = now - 300;
    for (const [timestamp] of this.requestCountsBySecond) {
      if (timestamp < cutoff) {
        this.requestCountsBySecond.delete(timestamp);
      }
    }
  }

  private calculateAverageResponseTime(requests: RequestMetrics[]): number {
    if (requests.length === 0) return 0;
    return this.calculateAverage(requests.map((r) => r.responseTime));
  }

  private calculateErrorRate(requests: RequestMetrics[]): number {
    if (requests.length === 0) return 0;
    const errorCount = requests.filter((r) => r.statusCode >= 400).length;
    return (errorCount / requests.length) * 100;
  }

  private calculateAverage(values: number[]): number {
    if (values.length === 0) return 0;
    return values.reduce((sum, val) => sum + val, 0) / values.length;
  }

  private calculatePercentile(sortedValues: number[], percentile: number): number {
    if (sortedValues.length === 0) return 0;
    const index = Math.ceil((percentile / 100) * sortedValues.length) - 1;
    return sortedValues[Math.max(0, Math.min(index, sortedValues.length - 1))];
  }

  private startCleanup(): void {
    // Clean old data every 5 minutes
    this.cleanupInterval = setInterval(
      () => {
        const cutoff = new Date(Date.now() - 60 * 60 * 1000); // 1 hour ago
        const beforeLength = this.requestHistory.length;

        this.requestHistory = this.requestHistory.filter((req) => req.timestamp > cutoff);

        if (this.requestHistory.length < beforeLength) {
          this.emit("metrics:cleaned", beforeLength - this.requestHistory.length);
        }
      },
      5 * 60 * 1000,
    ); // Every 5 minutes
  }

  /**
   * Cleanup resources
   */
  destroy(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
    }
    this.removeAllListeners();
  }
}

// Singleton instance
export const metricsService = new MetricsService();
