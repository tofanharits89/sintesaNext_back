import ExcelJS from "exceljs";
import { PassThrough } from "stream";

/**
 * Export Service
 * Handles data export to CSV and Excel formats
 */

const MONTHLY_COLS = new Set([
  "JAN", "FEB", "MAR", "APR", "MEI", "JUN",
  "JUL", "AGS", "SEP", "OKT", "NOV", "DES",
]);

/**
 * Check if a column should be treated as monetary / numeric for Excel formatting.
 * Mirrors the frontend's isMonetary logic so the .xlsx looks identical.
 */
function isMonetaryColumn(col: string): boolean {
  const c = col.toLowerCase();
  return (
    c.includes("pagu") ||
    c.includes("realisasi") ||
    c.includes("renc") ||
    c.includes("real") ||
    c.includes("blokir") ||
    c.includes("anggaran") ||
    c.includes("nilai_sp2d") ||
    c === "jmlpnrk" ||
    MONTHLY_COLS.has(col.toUpperCase())
  );
}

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

  /**
   * Convert data to an Excel buffer (.xlsx) using ExcelJS **streaming** workbook writer.
   * Unlike the regular Workbook, the streaming writer commits rows to the underlying
   * zip stream as we go, so peak memory is bounded to a small window of rows
   * instead of the entire dataset × 2 (raw data + workbook model).
   */
  async toExcelBuffer(data: any[], columns: string[]): Promise<Buffer> {
    // Collect output chunks via a PassThrough stream
    const chunks: Buffer[] = [];
    const passThrough = new PassThrough();
    passThrough.on("data", (chunk: Buffer) => chunks.push(chunk));

    const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
      stream: passThrough,
      useStyles: true,
      useSharedStrings: false, // faster, slightly larger file
    });

    (workbook as any).creator = "SintesaNEX";
    (workbook as any).created = new Date();

    const worksheet = workbook.addWorksheet("Inquiry Data", {
      views: [{ state: "frozen" as const, ySplit: 1 }],
    });

    // Column definitions
    worksheet.columns = columns.map((col) => ({
      header: col,
      key: col,
      width: isMonetaryColumn(col) ? 18 : 15,
    }));

    // Style the header row
    const headerRow = worksheet.getRow(1);
    headerRow.font = { bold: true };
    headerRow.alignment = { horizontal: "center", vertical: "middle" };
    headerRow.eachCell((cell) => {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFE2E8F0" },
      };
      cell.border = {
        bottom: { style: "thin", color: { argb: "FF94A3B8" } },
      };
    });
    headerRow.commit(); // flush header to stream

    // Pre-compute which columns are monetary
    const monetaryFlags = columns.map((c) => isMonetaryColumn(c));

    // Stream data rows — commit each row so ExcelJS can flush it
    for (let i = 0; i < data.length; i++) {
      const srcRow = data[i];
      const values: any[] = new Array(columns.length);

      for (let j = 0; j < columns.length; j++) {
        const raw = srcRow[columns[j]];
        if (raw === null || raw === undefined || raw === "") {
          values[j] = null;
          continue;
        }
        if (monetaryFlags[j]) {
          const num = Number(raw);
          values[j] = !Number.isNaN(num) ? num : raw;
        } else {
          values[j] = raw;
        }
      }

      const row = worksheet.addRow(values);

      // Apply number format to monetary cells
      for (let j = 0; j < columns.length; j++) {
        if (monetaryFlags[j]) {
          const cell = row.getCell(j + 1);
          if (typeof cell.value === "number") {
            cell.numFmt = "#,##0";
          }
        }
      }

      row.commit(); // flush this row — frees its memory
    }

    // Auto-filter on header
    if (columns.length > 0) {
      worksheet.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: 1, column: columns.length },
      };
    }

    // Commit worksheet and finalize workbook (flushes remaining data)
    worksheet.commit();
    await workbook.commit();

    return Buffer.concat(chunks);
  }
}
