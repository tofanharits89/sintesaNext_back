import { EventEmitter } from "events";

export interface CompressionRequest {
  id: string;
  endpoint: string;
  method: string;
  originalSize: number;
  compressedSize: number;
  compressionAlgorithm: "gzip" | "brotli" | "none";
  compressionTime: number;
  timestamp: Date;
  statusCode: number;
}

export interface CompressionStats {
  totalCompressed: number;
  totalUncompressed: number;
  compressionRatio: number;
  brotliUsage: number;
  gzipUsage: number;
  averageCompressionTime: number;
  totalRequests: number;
  requestsByEndpoint: Record<string, number>;
  requestsByStatus: Record<number, number>;
  timeRange: {
    start: Date;
    end: Date;
  };
}

export class CompressionService extends EventEmitter {
  private compressionHistory: CompressionRequest[] = [];
  private maxHistorySize = 10000;
  private cleaningInterval: NodeJS.Timeout | null = null;

  constructor() {
    super();
    this.startCleaning();
  }

  /**
   * Track a compression request
   */
  trackCompressionRequest(data: Omit<CompressionRequest, "id" | "timestamp">): void {
    const request: CompressionRequest = {
      ...data,
      id: this.generateId(),
      timestamp: new Date(),
    };

    this.compressionHistory.push(request);

    // Emit event for real-time monitoring
    this.emit("compression:tracked", request);

    // Clean history if too large
    if (this.compressionHistory.length > this.maxHistorySize) {
      this.compressionHistory.splice(0, this.compressionHistory.length - this.maxHistorySize);
    }
  }

  /**
   * Get comprehensive compression statistics
   */
  async getCompressionStats(timeRange?: { start: Date; end: Date }): Promise<CompressionStats> {
    let relevantHistory = this.compressionHistory;

    // Filter by time range if provided
    if (timeRange) {
      relevantHistory = this.compressionHistory.filter(
        (req) => req.timestamp >= timeRange.start && req.timestamp <= timeRange.end,
      );
    }

    if (relevantHistory.length === 0) {
      return this.getEmptyStats(timeRange?.start || new Date(), timeRange?.end || new Date());
    }

    const totalCompressed = relevantHistory.reduce((sum, req) => sum + req.compressedSize, 0);
    const totalUncompressed = relevantHistory.reduce((sum, req) => sum + req.originalSize, 0);
    const totalCompressionTime = relevantHistory.reduce((sum, req) => sum + req.compressionTime, 0);

    const brotliRequests = relevantHistory.filter(
      (req) => req.compressionAlgorithm === "brotli",
    ).length;
    const gzipRequests = relevantHistory.filter(
      (req) => req.compressionAlgorithm === "gzip",
    ).length;

    // Calculate requests by endpoint
    const requestsByEndpoint: Record<string, number> = {};
    relevantHistory.forEach((req) => {
      requestsByEndpoint[req.endpoint] = (requestsByEndpoint[req.endpoint] || 0) + 1;
    });

    // Calculate requests by status code
    const requestsByStatus: Record<number, number> = {};
    relevantHistory.forEach((req) => {
      requestsByStatus[req.statusCode] = (requestsByStatus[req.statusCode] || 0) + 1;
    });

    const start =
      timeRange?.start ||
      new Date(Math.min(...relevantHistory.map((req) => req.timestamp.getTime())));
    const end =
      timeRange?.end ||
      new Date(Math.max(...relevantHistory.map((req) => req.timestamp.getTime())));

    return {
      totalCompressed,
      totalUncompressed,
      compressionRatio: this.calculateCompressionRatio(totalCompressed, totalUncompressed),
      brotliUsage: (brotliRequests / relevantHistory.length) * 100,
      gzipUsage: (gzipRequests / relevantHistory.length) * 100,
      averageCompressionTime: totalCompressionTime / relevantHistory.length,
      totalRequests: relevantHistory.length,
      requestsByEndpoint,
      requestsByStatus,
      timeRange: { start, end },
    };
  }

  /**
   * Calculate compression ratio percentage
   */
  calculateCompressionRatio(compressed: number, uncompressed: number): number {
    if (uncompressed === 0) return 0;
    return ((uncompressed - compressed) / uncompressed) * 100;
  }

  /**
   * Get compression efficiency by endpoint
   */
  getCompressionByEndpoint(): Array<{
    endpoint: string;
    requests: number;
    avgCompressionRatio: number;
    avgCompressionTime: number;
  }> {
    const endpointStats: Record<
      string,
      {
        requests: number;
        totalCompressionRatio: number;
        totalCompressionTime: number;
      }
    > = {};

    this.compressionHistory.forEach((req) => {
      if (!endpointStats[req.endpoint]) {
        endpointStats[req.endpoint] = {
          requests: 0,
          totalCompressionRatio: 0,
          totalCompressionTime: 0,
        };
      }

      const ratio = this.calculateCompressionRatio(req.compressedSize, req.originalSize);
      endpointStats[req.endpoint].requests++;
      endpointStats[req.endpoint].totalCompressionRatio += ratio;
      endpointStats[req.endpoint].totalCompressionTime += req.compressionTime;
    });

    return Object.entries(endpointStats)
      .map(([endpoint, stats]) => ({
        endpoint,
        requests: stats.requests,
        avgCompressionRatio: stats.totalCompressionRatio / stats.requests,
        avgCompressionTime: stats.totalCompressionTime / stats.requests,
      }))
      .sort((a, b) => b.requests - a.requests);
  }

  /**
   * Get recent compression trends
   */
  getCompressionTrends(hours: number = 24): Array<{
    timestamp: Date;
    compressionRatio: number;
    requestCount: number;
  }> {
    const now = new Date();
    const startTime = new Date(now.getTime() - hours * 60 * 60 * 1000);

    const recentRequests = this.compressionHistory.filter((req) => req.timestamp >= startTime);

    // Group by hour
    const hourlyStats: Record<
      string,
      {
        totalRatio: number;
        count: number;
      }
    > = {};

    recentRequests.forEach((req) => {
      const hour = req.timestamp.toISOString().substring(0, 13); // YYYY-MM-DDTHH
      if (!hourlyStats[hour]) {
        hourlyStats[hour] = { totalRatio: 0, count: 0 };
      }

      const ratio = this.calculateCompressionRatio(req.compressedSize, req.originalSize);
      hourlyStats[hour].totalRatio += ratio;
      hourlyStats[hour].count++;
    });

    return Object.entries(hourlyStats)
      .map(([hour, stats]) => ({
        timestamp: new Date(hour + ":00:00.000Z"),
        compressionRatio: stats.totalRatio / stats.count,
        requestCount: stats.count,
      }))
      .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  }

  /**
   * Clear compression history
   */
  clearHistory(): void {
    this.compressionHistory = [];
    this.emit("compression:history-cleared");
  }

  /**
   * Get compression performance alerts
   */
  getPerformanceAlerts(): Array<{
    type: "slow_compression" | "poor_ratio" | "high_volume";
    message: string;
    severity: "low" | "medium" | "high";
    timestamp: Date;
  }> {
    const alerts = [];
    const recent = this.compressionHistory.filter(
      (req) => req.timestamp >= new Date(Date.now() - 60 * 60 * 1000), // Last hour
    );

    // Check for slow compression
    const slowRequests = recent.filter((req) => req.compressionTime > 100); // > 100ms
    if (slowRequests.length > 0) {
      alerts.push({
        type: "slow_compression" as const,
        message: `${slowRequests.length} requests with slow compression (>100ms) in the last hour`,
        severity: "medium" as const,
        timestamp: new Date(),
      });
    }

    // Check for poor compression ratios
    const poorRatioRequests = recent.filter((req) => {
      const ratio = this.calculateCompressionRatio(req.compressedSize, req.originalSize);
      return ratio < 10 && req.originalSize > 1024; // Only for files > 1KB
    });
    if (poorRatioRequests.length > recent.length * 0.3) {
      // > 30% of requests
      alerts.push({
        type: "poor_ratio" as const,
        message: `${Math.round((poorRatioRequests.length / recent.length) * 100)}% of requests have poor compression ratio (<10%)`,
        severity: "low" as const,
        timestamp: new Date(),
      });
    }

    // Check for high volume
    if (recent.length > 1000) {
      alerts.push({
        type: "high_volume" as const,
        message: `High compression volume: ${recent.length} requests in the last hour`,
        severity: "high" as const,
        timestamp: new Date(),
      });
    }

    return alerts;
  }

  private getEmptyStats(start: Date, end: Date): CompressionStats {
    return {
      totalCompressed: 0,
      totalUncompressed: 0,
      compressionRatio: 0,
      brotliUsage: 0,
      gzipUsage: 0,
      averageCompressionTime: 0,
      totalRequests: 0,
      requestsByEndpoint: {},
      requestsByStatus: {},
      timeRange: { start, end },
    };
  }

  private generateId(): string {
    return `comp_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  private startCleaning(): void {
    // Clean old data every hour
    this.cleaningInterval = setInterval(
      () => {
        const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000); // 24 hours ago
        const beforeLength = this.compressionHistory.length;

        this.compressionHistory = this.compressionHistory.filter((req) => req.timestamp > cutoff);

        if (this.compressionHistory.length < beforeLength) {
          this.emit("compression:cleaned", beforeLength - this.compressionHistory.length);
        }
      },
      60 * 60 * 1000,
    ); // Every hour
  }

  /**
   * Cleanup resources
   */
  destroy(): void {
    if (this.cleaningInterval) {
      clearInterval(this.cleaningInterval);
    }
    this.removeAllListeners();
  }
}

// Singleton instance
export const compressionService = new CompressionService();
