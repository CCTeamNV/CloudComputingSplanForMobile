// Personal schedule built in the client from the static session files (ADR 0013), in German local time.
import { PLAN_CACHE } from '@/auth'
import { catalogFile, getSubscriptions } from './catalog'
import type { components } from './schema'

export type PublicSession = components['schemas']['PublicSession']

export const KIND: Record<PublicSession['kind'], string> = {
  lecture: 'Vorlesung',
  lab: 'Labor',
  exercise: 'Übung',
  exam: 'Prüfung',
}

const TZ = 'Europe/Berlin'
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
const timeFormat = new Intl.DateTimeFormat('de-DE', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })

/** German calendar day (`yyyy-MM-dd`) of an instant, independent of the device's time zone. */
export const berlinDay = (instant: string | Date): string => dayFormat.format(new Date(instant))

/** `08:00` in German local time. */
export const berlinTime = (instant: string): string => timeFormat.format(new Date(instant))

/** Day arithmetic on `yyyy-MM-dd` strings (calendar days, no clock involved). */
export const addDays = (day: string, n: number): string => {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** 0 = Monday … 6 = Sunday. */
const weekdayOf = (day: string): number => (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7

/** Monday to Friday of the week containing `day`. */
export const weekDays = (day: string): string[] => {
  const monday = addDays(day, -weekdayOf(day))
  return [0, 1, 2, 3, 4].map((i) => addDays(monday, i))
}

/** All sessions of all files as one list, sorted by start. */
export const mergeSessions = (files: PublicSession[][]): PublicSession[] =>
  files.flat().sort((a, b) => a.start.localeCompare(b.start) || a.courseName.localeCompare(b.courseName, 'de'))

export const sessionsOn = (sessions: PublicSession[], day: string): PublicSession[] =>
  sessions.filter((s) => berlinDay(s.start) === day)

/** The session running now, or else the next one today; for highlighting. */
export const currentOrNext = (sessions: PublicSession[], now: Date): PublicSession | undefined => {
  const t = now.toISOString()
  return sessions.find((s) => !s.cancelled && s.end > t && berlinDay(s.start) === berlinDay(now))
}

/** First session after German calendar day `day` that takes place. */
export const nextAfter = (sessions: PublicSession[], day: string): PublicSession | undefined =>
  sessions.find((s) => !s.cancelled && berlinDay(s.start) > day)

/** A recurring slot of the timetable; `next` is its first remaining session, `count` how many still take place. */
export type Slot = { weekday: number; next: PublicSession; count: number } // weekday: 0 = Monday

/**
 * The remaining plan without dates (#94): slots (same course, kind, weekday and time) with at least three sessions left,
 * sorted by weekday, and every other session on its own, so rare ones do not get lost.
 */
export const overview = (sessions: PublicSession[], now: Date): { weekly: Slot[]; single: PublicSession[] } => {
  const groups = new Map<string, PublicSession[]>()
  for (const s of sessions) {
    if (s.end <= now.toISOString()) continue
    const key = [weekdayOf(berlinDay(s.start)), berlinTime(s.start), berlinTime(s.end), s.courseId, s.kind].join('|')
    groups.set(key, [...(groups.get(key) ?? []), s])
  }
  const all = [...groups.values()]
  return {
    weekly: all
      .filter((g) => g.length >= 3)
      .map((g) => ({
        weekday: weekdayOf(berlinDay(g[0].start)),
        next: g.find((s) => !s.cancelled) ?? g[0],
        count: g.filter((s) => !s.cancelled).length,
      }))
      .sort((a, b) => a.weekday - b.weekday || berlinTime(a.next.start).localeCompare(berlinTime(b.next.start))),
    single: mergeSessions(all.filter((g) => g.length < 3)),
  }
}

/** Changed in the last `hours` (cancellation, room change or an edit by the admin); for the "recently changed" hint. */
export const recentlyChanged = (s: PublicSession, now: Date, hours = 48): boolean =>
  now.getTime() - new Date(s.updatedAt).getTime() < hours * 3_600_000

/** Subscriptions first (they bring the signature), then one file per course in parallel; kept for offline use. */
export async function loadSchedule(): Promise<PublicSession[]> {
  const courses = await getSubscriptions()
  const sessions = mergeSessions(
    await Promise.all(courses.map((c) => catalogFile<PublicSession[]>(`sessions/${c.id}.json`))),
  )
  try {
    localStorage.setItem(PLAN_CACHE, JSON.stringify({ savedAt: new Date().toISOString(), sessions }))
  } catch {
    // storage full or private mode: works, just not offline
  }
  return sessions
}

/** The plan of the last successful load, if any (#35). */
export const cachedSchedule = (): { savedAt: string; sessions: PublicSession[] } | null => {
  try {
    return JSON.parse(localStorage.getItem(PLAN_CACHE) ?? 'null') as { savedAt: string; sessions: PublicSession[] }
  } catch {
    return null
  }
}
