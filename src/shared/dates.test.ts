import { describe, expect, it } from 'vitest'
import {
  combineLocalDateTime,
  dayBounds,
  formatDateTime,
  formatISO,
  formatTime,
  fromISO,
  isFutureDate,
  parsePastDateTime,
  presetRange,
  toISO,
  toLocalDateInput,
  toLocalTimeInput,
  type StoreDateFormat
} from './dates'

describe('dates', () => {
  it('round-trips through ISO without loss', () => {
    const d = new Date('2026-09-05T10:30:00.000Z')
    expect(fromISO(toISO(d)).getTime()).toBe(d.getTime())
  })

  it('formats ISO into each store format', () => {
    const iso = '2026-09-05T10:30:00.000Z'
    const cases: Array<[StoreDateFormat, string]> = [
      ['MM/DD/YYYY', '09/05/2026'],
      ['DD/MM/YYYY', '05/09/2026'],
      ['YYYY-MM-DD', '2026-09-05']
    ]
    for (const [fmt, expected] of cases) {
      expect(formatISO(iso, fmt)).toBe(expected)
    }
  })

  it('appends local 24h time for date-time display', () => {
    const out = formatDateTime('2026-09-05T10:30:00.000Z', 'YYYY-MM-DD')
    expect(out).toMatch(/^2026-09-05 \d{2}:\d{2}$/)
  })

  it('formats ISO into local 24h time', () => {
    const d = new Date('2026-11-14T11:05:00.000Z')
    const expected = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
    expect(formatTime('2026-11-14T11:05:00.000Z')).toBe(expected)
  })

  it('converts draft dates to ISO day bounds', () => {
    const bounds = dayBounds({ from: new Date(2026, 8, 5, 15, 30), to: new Date(2026, 8, 6, 9, 15) })
    const from = new Date(bounds.from)
    const to = new Date(bounds.to)
    expect([from.getHours(), from.getMinutes(), from.getSeconds()]).toEqual([0, 0, 0])
    expect([to.getHours(), to.getMinutes()]).toEqual([23, 59])
    expect(from.getTime()).toBeLessThan(to.getTime())
  })

  it('formats local date/time inputs and parses past date-times', () => {
    const now = new Date(2026, 8, 5, 15, 30, 0)
    expect(toLocalDateInput(now)).toBe('2026-09-05')
    expect(toLocalTimeInput(now)).toBe('15:30')

    const valid = parsePastDateTime('2026-09-04', '14:15', now)
    expect(valid.error).toBeNull()
    expect(valid.date).toEqual(new Date(2026, 8, 4, 14, 15, 0))

    expect(parsePastDateTime('2026-09-05', '15:31', now)).toEqual({ date: null, error: 'future' })
    expect(parsePastDateTime('2026-02-30', '10:00', now)).toEqual({ date: null, error: 'invalid' })
    expect(combineLocalDateTime('', '10:00')).toBeNull()
    expect(isFutureDate(new Date(2026, 8, 5, 15, 31, 0), now)).toBe(true)
    expect(isFutureDate(new Date(2026, 8, 5, 15, 30, 0), now)).toBe(false)
  })
})

describe('presetRange', () => {
  // Saturday 2026-09-05 15:00 local.
  const now = new Date(2026, 8, 5, 15, 0, 0)

  it('bounds today to start of day', () => {
    const r = presetRange('today', now)
    expect(r.from).toEqual(new Date(2026, 8, 5, 0, 0, 0))
    expect(r.to).toBe(now)
  })

  it('starts the week on Monday', () => {
    expect(presetRange('week', now).from).toEqual(new Date(2026, 7, 31, 0, 0, 0))
  })

  it('spans calendar month and year', () => {
    expect(presetRange('month', now).from).toEqual(new Date(2026, 8, 1, 0, 0, 0))
    expect(presetRange('year', now).from).toEqual(new Date(2026, 0, 1, 0, 0, 0))
  })

  it('spans trailing 30 days, 1 year and 5 years', () => {
    expect(presetRange('lastMonth', now).from).toEqual(new Date(2026, 7, 6, 0, 0, 0))
    expect(presetRange('lastYear', now).from).toEqual(new Date(2025, 8, 5, 0, 0, 0))
    expect(presetRange('last5Years', now).from).toEqual(new Date(2021, 8, 5, 0, 0, 0))
  })
})
