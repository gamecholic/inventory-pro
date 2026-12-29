import { endOfDay, format, startOfDay, startOfMonth, startOfWeek, startOfYear, subDays, subYears } from 'date-fns'

export type StoreDateFormat = 'MM/DD/YYYY' | 'DD/MM/YYYY' | 'YYYY-MM-DD'

const FNS_FORMAT: Record<StoreDateFormat, string> = {
  'MM/DD/YYYY': 'MM/dd/yyyy',
  'DD/MM/YYYY': 'dd/MM/yyyy',
  'YYYY-MM-DD': 'yyyy-MM-dd'
}

/** Date → ISO8601 UTC string for the IPC wire. Call at the edge, never store local formats. */
export function toISO(date: Date): string {
  return date.toISOString()
}

/** ISO8601 string → Date. */
export function fromISO(iso: string): Date {
  return new Date(iso)
}

/** ISO8601 → store display format (renderer only, features §1.3). */
export function formatISO(iso: string, fmt: StoreDateFormat): string {
  return format(fromISO(iso), FNS_FORMAT[fmt])
}

/** ISO8601 → store date + 24h time (sales list §6.1, reprint §6.4). */
export function formatDateTime(iso: string, fmt: StoreDateFormat): string {
  const d = fromISO(iso)
  return `${format(d, FNS_FORMAT[fmt])} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** ISO8601 → local 24h time (backup status badge). */
export function formatTime(iso: string): string {
  const d = fromISO(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** Local Date → `YYYY-MM-DD` for HTML `<input type="date">`. */
export function toLocalDateInput(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Local Date → `HH:mm` for HTML `<input type="time">`. */
export function toLocalTimeInput(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/**
 * Combine `YYYY-MM-DD` + `HH:mm` (local time) into a Date.
 * Returns null if empty, malformed, or calendar-invalid (e.g. Feb 30).
 */
export function combineLocalDateTime(dateStr: string, timeStr: string): Date | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim())
  const tm = /^(\d{2}):(\d{2})$/.exec(timeStr.trim())
  if (!dm || !tm) return null
  const year = Number(dm[1])
  const month = Number(dm[2])
  const day = Number(dm[3])
  const hours = Number(tm[1])
  const minutes = Number(tm[2])
  if (hours > 23 || minutes > 59) return null
  const d = new Date(year, month - 1, day, hours, minutes, 0, 0)
  if (
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day ||
    d.getHours() !== hours ||
    d.getMinutes() !== minutes
  ) {
    return null
  }
  return d
}

/** True when `date` is strictly later than `now` (used to block future sale dates). */
export function isFutureDate(date: Date, now: Date = new Date()): boolean {
  return date.getTime() > now.getTime()
}

/** Parse local `YYYY-MM-DD` + `HH:mm` for late/backdated sales; rejects invalid or future timestamps. */
export function parsePastDateTime(
  dateStr: string,
  timeStr: string,
  now: Date = new Date()
): { date: Date; error: null } | { date: null; error: 'invalid' | 'future' } {
  const date = combineLocalDateTime(dateStr, timeStr)
  if (!date) return { date: null, error: 'invalid' }
  if (isFutureDate(date, now)) return { date: null, error: 'future' }
  return { date, error: null }
}

/** Draft {from,to} Dates → applied ISO day bounds (§6.2, §7.4, §8). */
export function dayBounds(range: { from: Date; to: Date }): { from: string; to: string } {
  return { from: toISO(startOfDay(range.from)), to: toISO(endOfDay(range.to)) }
}

/** Start of today (local) as ISO — for default filter ranges like "last 30 days". */
export function todayISO(): string {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.toISOString()
}

export type DatePreset =
  | 'today'
  | 'week'
  | 'month'
  | 'year'
  | 'lastMonth'
  | 'lastYear'
  | 'last5Years'

/** Quick ranges for the sales date filter. Week starts Monday. End is always now. */
export function presetRange(preset: DatePreset, now: Date = new Date()): { from: Date; to: Date } {
  const to = now
  switch (preset) {
    case 'today':
      return { from: startOfDay(now), to }
    case 'week':
      return { from: startOfWeek(now, { weekStartsOn: 1 }), to }
    case 'month':
      return { from: startOfMonth(now), to }
    case 'year':
      return { from: startOfYear(now), to }
    case 'lastMonth':
      return { from: startOfDay(subDays(now, 30)), to }
    case 'lastYear':
      return { from: startOfDay(subYears(now, 1)), to }
    case 'last5Years':
      return { from: startOfDay(subYears(now, 5)), to }
  }
}
