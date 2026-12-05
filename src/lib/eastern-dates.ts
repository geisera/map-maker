// Dates for the admin's date ranges, as calendar days in New York (YYYY-MM-DD), the shop's day. Works in
// the browser and on the server.
const zone = "America/New_York";
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

export const isDay = (value: unknown): value is string =>
  typeof value === "string" && dayPattern.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);

// Today (or the day of `at`) in New York.
export function easternDay(at = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

export function addDays(day: string, days: number) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// The moment a New York day starts, in UTC (handles daylight saving time).
export function easternMidnight(day: string) {
  const [year, month, date] = day.split("-").map(Number);
  const offset = (at: number) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23",
      year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })
      .formatToParts(new Date(at)).map(part => [part.type, part.value]));
    return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) - at;
  };
  let guess = Date.UTC(year, month - 1, date);
  for (let i = 0; i < 2; i++) guess = Date.UTC(year, month - 1, date) - offset(guess);
  return new Date(guess);
}

export type RangePreset = "all" | "today" | "last7" | "last30" | "thisMonth" | "lastMonth" | "thisQuarter" | "thisYear" | "custom";
export const rangePresets: { value: RangePreset; label: string }[] = [
  { value: "all", label: "All time" }, { value: "today", label: "Today" }, { value: "last7", label: "Last 7 days" },
  { value: "last30", label: "Last 30 days" }, { value: "thisMonth", label: "This month" }, { value: "lastMonth", label: "Last month" },
  { value: "thisQuarter", label: "This quarter" }, { value: "thisYear", label: "This year" }, { value: "custom", label: "Custom range…" },
];

// The first and last day (inclusive) of a preset, counted from `today`; null for all time and custom.
export function presetRange(preset: RangePreset, today = easternDay()): { from: string; to: string } | null {
  const [year, month] = today.split("-").map(Number);
  const first = (y: number, m: number) => new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 10);
  switch (preset) {
    case "today": return { from: today, to: today };
    case "last7": return { from: addDays(today, -6), to: today };
    case "last30": return { from: addDays(today, -29), to: today };
    case "thisMonth": return { from: first(year, month), to: today };
    case "lastMonth": return { from: first(year, month - 1), to: addDays(first(year, month), -1) };
    case "thisQuarter": return { from: first(year, Math.floor((month - 1) / 3) * 3 + 1), to: today };
    case "thisYear": return { from: `${year}-01-01`, to: today };
    default: return null;
  }
}
