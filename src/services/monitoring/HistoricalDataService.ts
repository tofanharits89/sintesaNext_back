import { EventEmitter } from "events";
import * as cron from "node-cron";

export interface MetricsSnapshot {
  timestamp: Date;
  hitRate: number;
  averageQueryTime: number;
  compressionRatio: number;
  memoryUsage: number;
  cpuUsage: number;
  activeConnections: number;
  requestsPerSecond: number;
  errorRate: number;
  diskUsage: number;
}

export interface HistoricalData {
  timeRange: string;
  hitRateHistory: Array<{
    timestamp: Date;
    hitRate: number;
    missRate: number;
  }>;
  responseTimeHistory: Array<{
    timestamp: Date;
    avgResponseTime: number;
    p95ResponseTime: number;
    p99ResponseTime: number;
  }>;
  compressionHistory: Array<{
    timestamp: Date;
    compressionRatio: number;
    originalSize: number;
    compressedSize: number;
  }>;
  errorRateHistory: Array<{
    timestamp: Date;
    errorRate: number;
    successRate: number;
  }>;
  systemMetricsHistory: Array<{
    timestamp: Date;
    memoryUsage: number;
    cpuUsage: number;
    diskUsage: number;
    activeConnections: number;
  }>;
}

export interface TimeRange {
  start: Date;
  end: Date;
  interval: number; // in minutes
}

export class HistoricalDataService extends EventEmitter {
  private historicalData: Map<string, MetricsSnapshot[]> = new Map();
  private maxDataPoints = 10080; // 7 days of 1-minute data
  private collectionInterval: NodeJS.Timeout | null = null;
  private isCollecting = false;

  constructor() {
    super();
    this.startDataCollection();
  }

  /**
   * Get historical data for specified time range
   */
  async getHistoricalData(timeRange: string): Promise<HistoricalData> {
    const range = this.parseTimeRange(timeRange);
    const dataKey = this.generateDataKey(timeRange);

    let snapshots = this.historicalData.get(dataKey) || [];

    // If no data exists, generate mock data
    if (snapshots.length === 0) {
      snapshots = await this.generateMockData(timeRange);
      this.historicalData.set(dataKey, snapshots);
    }

    // Filter by time range
    const filteredSnapshots = snapshots.filter(
      (snapshot) => snapshot.timestamp >= range.start && snapshot.timestamp <= range.end,
    );

    return {
      timeRange,
      hitRateHistory: this.extractHitRateHistory(filteredSnapshots),
      responseTimeHistory: this.extractResponseTimeHistory(filteredSnapshots),
      compressionHistory: this.extractCompressionHistory(filteredSnapshots),
      errorRateHistory: this.extractErrorRateHistory(filteredSnapshots),
      systemMetricsHistory: this.extractSystemMetricsHistory(filteredSnapshots),
    };
  }

  /**
   * Store metrics snapshot
   */
  storeHistoricalData(data: MetricsSnapshot): void {
    const dataKey = this.generateDataKey("1h"); // Store in 1-hour buckets
    const existing = this.historicalData.get(dataKey) || [];

    existing.push(data);

    // Sort by timestamp
    existing.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

    // Limit data points
    if (existing.length > this.maxDataPoints) {
      existing.splice(0, existing.length - this.maxDataPoints);
    }

    this.historicalData.set(dataKey, existing);

    // Emit data stored event
    this.emit("data:stored", data);
  }

  /**
   * Generate mock data for development/testing
   */
  async generateMockData(timeRange: string): Promise<MetricsSnapshot[]> {
    const range = this.parseTimeRange(timeRange);
    const snapshots: MetricsSnapshot[] = [];

    const totalPoints = Math.floor(
      (range.end.getTime() - range.start.getTime()) / (range.interval * 60 * 1000),
    );

    for (let i = 0; i < totalPoints; i++) {
      const timestamp = new Date(range.start.getTime() + i * range.interval * 60 * 1000);

      // Generate realistic-looking mock data with some patterns
      const baseHitRate = 85;
      const baseResponseTime = 200;
      const baseCompressionRatio = 75;
      const baseMemoryUsage = 60;
      const baseCpuUsage = 30;

      // Add some variation and patterns
      const timeVariation = Math.sin(i / 20) * 10; // Daily pattern
      const randomVariation = (Math.random() - 0.5) * 20; // Random noise

      snapshots.push({
        timestamp,
        hitRate: Math.max(60, Math.min(99, baseHitRate + timeVariation + randomVariation)),
        averageQueryTime: Math.max(50, baseResponseTime + randomVariation * 2),
        compressionRatio: Math.max(50, Math.min(90, baseCompressionRatio + randomVariation)),
        memoryUsage: Math.max(30, Math.min(85, baseMemoryUsage + Math.sin(i / 10) * 15)),
        cpuUsage: Math.max(10, Math.min(80, baseCpuUsage + Math.abs(Math.sin(i / 15)) * 20)),
        activeConnections: Math.floor(20 + Math.random() * 30 + Math.sin(i / 8) * 10),
        requestsPerSecond: Math.max(5, Math.floor(15 + Math.random() * 10 + Math.sin(i / 12) * 5)),
        errorRate: Math.max(0, Math.min(5, Math.random() * 3)),
        diskUsage: 45 + Math.random() * 20,
      });
    }

    return snapshots;
  }

  /**
   * Collect current metrics and store as snapshot
   */
  async collectMetrics(): Promise<void> {
    if (this.isCollecting) return;

    this.isCollecting = true;

    try {
      const snapshot: MetricsSnapshot = {
        timestamp: new Date(),
        hitRate: await this.getCurrentHitRate(),
        averageQueryTime: await this.getCurrentAverageQueryTime(),
        compressionRatio: await this.getCurrentCompressionRatio(),
        memoryUsage: this.getCurrentMemoryUsage(),
        cpuUsage: await this.getCurrentCpuUsage(),
        activeConnections: await this.getCurrentActiveConnections(),
        requestsPerSecond: await this.getCurrentRequestsPerSecond(),
        errorRate: await this.getCurrentErrorRate(),
        diskUsage: await this.getCurrentDiskUsage(),
      };

      this.storeHistoricalData(snapshot);
      this.emit("metrics:collected", snapshot);
    } catch (error) {
      console.error("Error collecting metrics:", error);
      this.emit("metrics:error", error);
    } finally {
      this.isCollecting = false;
    }
  }

  /**
   * Get aggregated statistics for time range
   */
  getAggregatedStats(timeRange: string): {
    avgHitRate: number;
    avgResponseTime: number;
    avgCompressionRatio: number;
    avgMemoryUsage: number;
    avgCpuUsage: number;
    totalRequests: number;
    maxErrorRate: number;
    uptime: number;
  } {
    const range = this.parseTimeRange(timeRange);
    const dataKey = this.generateDataKey(timeRange);
    const snapshots = this.historicalData.get(dataKey) || [];

    const filtered = snapshots.filter(
      (snapshot) => snapshot.timestamp >= range.start && snapshot.timestamp <= range.end,
    );

    if (filtered.length === 0) {
      return {
        avgHitRate: 0,
        avgResponseTime: 0,
        avgCompressionRatio: 0,
        avgMemoryUsage: 0,
        avgCpuUsage: 0,
        totalRequests: 0,
        maxErrorRate: 0,
        uptime: 0,
      };
    }

    return {
      avgHitRate: this.average(filtered.map((s) => s.hitRate)),
      avgResponseTime: this.average(filtered.map((s) => s.averageQueryTime)),
      avgCompressionRatio: this.average(filtered.map((s) => s.compressionRatio)),
      avgMemoryUsage: this.average(filtered.map((s) => s.memoryUsage)),
      avgCpuUsage: this.average(filtered.map((s) => s.cpuUsage)),
      totalRequests: filtered.map((s) => s.requestsPerSecond).reduce((a, b) => a + b, 0) * 60, // Convert to total per minute
      maxErrorRate: Math.max(...filtered.map((s) => s.errorRate)),
      uptime: Date.now() - process.uptime() * 1000,
    };
  }

  /**
   * Clear historical data
   */
  clearHistoricalData(timeRange?: string): void {
    if (timeRange) {
      this.historicalData.delete(this.generateDataKey(timeRange));
    } else {
      this.historicalData.clear();
    }
    this.emit("data:cleared", timeRange);
  }

  /**
   * Export historical data to CSV
   */
  exportToCSV(timeRange: string): string {
    const range = this.parseTimeRange(timeRange);
    const dataKey = this.generateDataKey(timeRange);
    const snapshots = this.historicalData.get(dataKey) || [];

    const filtered = snapshots.filter(
      (snapshot) => snapshot.timestamp >= range.start && snapshot.timestamp <= range.end,
    );

    if (filtered.length === 0) {
      return "No data available for the specified time range";
    }

    const headers = [
      "timestamp",
      "hitRate",
      "averageQueryTime",
      "compressionRatio",
      "memoryUsage",
      "cpuUsage",
      "activeConnections",
      "requestsPerSecond",
      "errorRate",
      "diskUsage",
    ];

    const rows = filtered.map((snapshot) => [
      snapshot.timestamp.toISOString(),
      snapshot.hitRate.toFixed(2),
      snapshot.averageQueryTime.toFixed(2),
      snapshot.compressionRatio.toFixed(2),
      snapshot.memoryUsage.toFixed(2),
      snapshot.cpuUsage.toFixed(2),
      snapshot.activeConnections.toString(),
      snapshot.requestsPerSecond.toFixed(2),
      snapshot.errorRate.toFixed(2),
      snapshot.diskUsage.toFixed(2),
    ]);

    return [headers, ...rows].map((row) => row.join(",")).join("\n");
  }

  private parseTimeRange(timeRange: string): TimeRange {
    const now = new Date();
    let start: Date;
    let end: Date = now;
    let interval: number;

    switch (timeRange) {
      case "1h":
        start = new Date(now.getTime() - 60 * 60 * 1000);
        interval = 1;
        break;
      case "6h":
        start = new Date(now.getTime() - 6 * 60 * 60 * 1000);
        interval = 5;
        break;
      case "24h":
        start = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        interval = 15;
        break;
      case "7d":
        start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        interval = 60;
        break;
      case "30d":
        start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        interval = 180;
        break;
      default:
        // Default to 24 hours
        start = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        interval = 15;
    }

    return { start, end, interval };
  }

  private generateDataKey(timeRange: string): string {
    return `metrics_${timeRange}`;
  }

  private extractHitRateHistory(snapshots: MetricsSnapshot[]) {
    return snapshots.map((snapshot) => ({
      timestamp: snapshot.timestamp,
      hitRate: snapshot.hitRate,
      missRate: 100 - snapshot.hitRate,
    }));
  }

  private extractResponseTimeHistory(snapshots: MetricsSnapshot[]) {
    return snapshots.map((snapshot) => ({
      timestamp: snapshot.timestamp,
      avgResponseTime: snapshot.averageQueryTime,
      p95ResponseTime: snapshot.averageQueryTime * 1.5, // Mock P95
      p99ResponseTime: snapshot.averageQueryTime * 2, // Mock P99
    }));
  }

  private extractCompressionHistory(snapshots: MetricsSnapshot[]) {
    return snapshots.map((snapshot) => ({
      timestamp: snapshot.timestamp,
      compressionRatio: snapshot.compressionRatio,
      originalSize: 1000, // Mock original size
      compressedSize: 1000 * (1 - snapshot.compressionRatio / 100), // Calculate compressed size
    }));
  }

  private extractErrorRateHistory(snapshots: MetricsSnapshot[]) {
    return snapshots.map((snapshot) => ({
      timestamp: snapshot.timestamp,
      errorRate: snapshot.errorRate,
      successRate: 100 - snapshot.errorRate,
    }));
  }

  private extractSystemMetricsHistory(snapshots: MetricsSnapshot[]) {
    return snapshots.map((snapshot) => ({
      timestamp: snapshot.timestamp,
      memoryUsage: snapshot.memoryUsage,
      cpuUsage: snapshot.cpuUsage,
      diskUsage: snapshot.diskUsage,
      activeConnections: snapshot.activeConnections,
    }));
  }

  private async getCurrentHitRate(): Promise<number> {
    // This should integrate with your actual cache service
    return 85 + Math.random() * 10;
  }

  private async getCurrentAverageQueryTime(): Promise<number> {
    // This should integrate with your actual metrics service
    return 200 + Math.random() * 50;
  }

  private async getCurrentCompressionRatio(): Promise<number> {
    // This should integrate with your compression service
    return 75 + Math.random() * 10;
  }

  private getCurrentMemoryUsage(): number {
    const memoryUsage = process.memoryUsage();
    return (memoryUsage.heapUsed / memoryUsage.heapTotal) * 100;
  }

  private async getCurrentCpuUsage(): Promise<number> {
    // This would need integration with system monitoring
    return 30 + Math.random() * 20;
  }

  private async getCurrentActiveConnections(): Promise<number> {
    // This should integrate with your metrics service
    return Math.floor(20 + Math.random() * 15);
  }

  private async getCurrentRequestsPerSecond(): Promise<number> {
    // This should integrate with your metrics service
    return 10 + Math.random() * 10;
  }

  private async getCurrentErrorRate(): Promise<number> {
    // This should integrate with your metrics service
    return Math.random() * 2;
  }

  private async getCurrentDiskUsage(): Promise<number> {
    try {
      const si = await import("systeminformation");
      const disks = await si.fsSize();

      // Find valid disk (skip phantom drives with 0 size)
      const appDrive = process.cwd().charAt(0).toUpperCase() + ":";
      const validDisks = disks.filter((d) => d.size > 0);
      const mainDisk = validDisks.find((d) => d.mount.toUpperCase().startsWith(appDrive))
        || validDisks[0];

      if (mainDisk && mainDisk.size > 0) {
        return (mainDisk.used / mainDisk.size) * 100;
      }
    } catch {
      // Fallback to mock if systeminformation fails
    }
    return 50 + Math.random() * 15;
  }

  private average(values: number[]): number {
    if (values.length === 0) return 0;
    return values.reduce((sum, val) => sum + val, 0) / values.length;
  }

  private startDataCollection(): void {
    // Collect metrics every minute
    this.collectionInterval = setInterval(async () => {
      await this.collectMetrics();
    }, 60000);

    // Also collect on cron schedule for more precise timing
    cron.schedule("* * * * *", async () => {
      await this.collectMetrics();
    });
  }

  /**
   * Stop data collection
   */
  stopDataCollection(): void {
    if (this.collectionInterval) {
      clearInterval(this.collectionInterval);
    }
    cron.getTasks().forEach((task) => task.stop());
  }

  /**
   * Cleanup resources
   */
  destroy(): void {
    this.stopDataCollection();
    this.removeAllListeners();
  }
}

// Singleton instance
export const historicalDataService = new HistoricalDataService();
