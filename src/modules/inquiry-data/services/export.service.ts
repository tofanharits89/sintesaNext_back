/**
 * Export Service
 * Handles data export to CSV and Excel formats
 */

export class ExportService {
  /**
   * Convert data to CSV format
   */
  toCsv(data: any[], columns: string[]): string {
    if (!data || !data.length) return "";
    const header = columns.join(",");
    const esc = (v: any) => {
      if (v === null || v === undefined) return "";
      const s = String(v);
      if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
      return s;
    };
    const body = data.map((row) => columns.map((c) => esc((row as any)[c])).join(","));
    return [header, ...body].join("\n");
  }
}
