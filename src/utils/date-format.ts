// Centralized calendar-like date formatter (Option A)
// Format: dd MMM yyyy, HH.mm (Indonesian locale, 24-hour)
// Robust parsing: supports Date, epoch seconds/ms, SQL timestamps, and ISO strings

function parseToDate(input: any): Date | null {
  try {
    if (input == null) return null;

    if (input instanceof Date) return isNaN(input.getTime()) ? null : input;

    if (typeof input === "number") {
      const ms = input < 1e12 ? input * 1000 : input;
      const d = new Date(ms);
      return isNaN(d.getTime()) ? null : d;
    }

    if (typeof input === "string") {
      const raw = input.trim();
      if (!raw) return null;

      if (/^\d+$/.test(raw)) {
        const num = Number(raw);
        const ms = raw.length <= 10 ? num * 1000 : num; // 10-digit seconds vs 13-digit ms
        const d = new Date(ms);
        return isNaN(d.getTime()) ? null : d;
      }

      let normalized = raw.includes("T") ? raw : raw.replace(" ", "T");
      // Reduce fractional seconds to 3 digits (milliseconds)
      normalized = normalized.replace(/\.(\d{3})\d+/, ".$1");
      // If has time but no timezone, assume UTC to avoid local DST pitfalls
      if (normalized.includes("T") && !/[Zz]|[+-]\d{2}:?\d{2}$/.test(normalized)) {
        normalized += "Z";
      }
      const d = new Date(normalized);
      return isNaN(d.getTime()) ? null : d;
    }
  } catch {
    // ignore; return null below
  }
  return null;
}

export function formatCalendarDate(input: any): string {
  const d = parseToDate(input);
  if (!d) return "—";

  // Use Intl for Indonesian locale. Replace default "pukul" with comma.
  try {
    let text = new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(d);

    // Many id-ID environments include "pukul" between date/time; normalize to comma
    text = text.replace(" pukul ", ", ");

    // Use dot as time separator (HH.mm) per requirement
    // Convert HH:MM to HH.MM
    text = text.replace(/(\d{2}):(\d{2})/, (_m, h, m) => `${h}.${m}`);
    return text;
  } catch {
    return "—";
  }
}

