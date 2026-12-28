// Seed data and session generation, no AWS calls (tested in seed-plan.test.ts).
import { createHash } from 'node:crypto'
import { berlinMidnight, utcStamp } from '../backend/shared/keys.ts'
import { sebCourses } from './seb-courses.ts'

export const TEST_DOMAIN = 'loadtest.example.com'

export const programs = [
  { id: 'seb', name: 'Software Engineering (B.Sc.)', semesters: 7 },
  { id: 'wib', name: 'Wirtschaftsinformatik (B.Sc.)', semesters: 7 },
]

// Lecturers of the SEB courses are the real names from the public Modulhandbuch (seb-courses.ts); everyone else is
// fictional. All accounts are on the test domain, so no real mailbox is involved and the pre-signup trigger accepts them.
type Staff = { key: string; email: string; group: 'admin' | 'lecturer'; name?: string }

/** `Prof. Dr.-Ing. Andreas Heil` → `andreas-heil`. */
export const personKey = (name: string): string => slug(name.replace(/\b(Prof|Dr|rer|nat|Ing)\.(-Ing\.)?/g, ''))

const lecturerNames = [...new Set(sebCourses.flatMap((c) => c.lecturers))]

export const staff: Staff[] = [
  { key: 'admin', email: `admin@${TEST_DOMAIN}`, group: 'admin' },
  { key: 'beispiel', email: `dozent.beispiel@${TEST_DOMAIN}`, group: 'lecturer', name: 'Prof. Dr. Erika Beispiel' },
  { key: 'muster', email: `dozent.muster@${TEST_DOMAIN}`, group: 'lecturer', name: 'Prof. Dr. Max Muster' },
  ...lecturerNames.map((name) => {
    const key = personKey(name)
    return { key, email: `${key.replace('-', '.')}@${TEST_DOMAIN}`, group: 'lecturer' as const, name }
  }),
]

export type Kind = 'lecture' | 'lab' | 'exercise' | 'exam'
type Slot = { weekday: number; from: string; to: string; room: string; kind: Kind } // weekday: 1 = Monday

export type SeedCourse = {
  id: string
  name: string
  shortName: string
  programId: string
  semester: number
  lecturer: string // staff key; gets lecturerId (the lecturer view)
  lecturerName?: string // shown in the app; all lecturers when there are several
  slots: Slot[]
}

/** Course id like the admin Lambda's (`seb-3-datenbanken-1`). */
function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

const BLOCKS = [
  ['08:00', '09:30'],
  ['09:45', '11:15'],
  ['11:30', '13:00'],
  ['14:00', '15:30'],
  ['15:45', '17:15'],
]
const ROOMS = ['A.105', 'A.207', 'B.302', 'E.101', 'F.012', 'F.201', 'G.110', 'T.101']

/**
 * Times and rooms are not in the Modulhandbuch: each course gets one 90-minute slot, courses with 4+ SWS a second one
 * on another day; no two courses of a semester and no two courses of a lecturer overlap. Deterministic.
 */
const planSeb = (): SeedCourse[] => {
  const busy = new Set<string>()
  return sebCourses.map((c, n) => {
    const who = [`semester-${c.semester}`, ...c.lecturers.map(personKey)]
    const slots: Slot[] = []
    for (let i = 0; slots.length < (c.sws >= 4 ? 2 : 1) && i < 25; i++) {
      const weekday = (i % 5) + 1
      const block = Math.floor(i / 5)
      if (slots.some((s) => s.weekday === weekday) || who.some((w) => busy.has(`${w}|${weekday}|${block}`))) continue
      who.forEach((w) => busy.add(`${w}|${weekday}|${block}`))
      const kind: Kind = c.lab ? 'lab' : slots.length ? 'exercise' : 'lecture'
      slots.push({
        weekday,
        from: BLOCKS[block][0],
        to: BLOCKS[block][1],
        room: ROOMS[(n + slots.length) % ROOMS.length],
        kind,
      })
    }
    if (slots.length === 0) throw new Error(`no free slot for ${c.code}`)
    return {
      id: `seb-${c.semester}-${slug(c.name)}`.slice(0, 64).replace(/-$/, ''),
      name: c.name,
      shortName: c.code,
      programId: 'seb',
      semester: c.semester,
      lecturer: personKey(c.lecturers[0]),
      lecturerName: c.lecturers.join(', '),
      slots,
    }
  })
}

export const courses: SeedCourse[] = [
  ...planSeb(),
  {
    id: 'wib-3-datenbanken',
    name: 'Datenbanken',
    shortName: 'DB',
    programId: 'wib',
    semester: 3,
    lecturer: 'beispiel',
    slots: [{ weekday: 2, from: '14:00', to: '15:30', room: 'C.110', kind: 'lecture' }],
  },
]

/** Semester whose SEB courses the load-test users follow, so their plan has content. */
export const TEST_USER_SEMESTER = 3

const day = (iso: string) => new Date(`${iso}T00:00:00Z`)
const iso = (d: Date) => d.toISOString().slice(0, 10)

/** Lecture period of the semester containing `today` (approximate HHN dates), with the Christmas break. */
export const semesterOf = (today: Date): { start: string; end: string; breaks: [string, string][] } => {
  const y = today.getUTCFullYear()
  const m = today.getUTCMonth() + 1
  if (m >= 3 && m <= 8) return { start: `${y}-03-16`, end: `${y}-07-10`, breaks: [] }
  const ws = m >= 9 ? y : y - 1
  return { start: `${ws}-10-01`, end: `${ws + 1}-01-31`, breaks: [[`${ws}-12-23`, `${ws + 1}-01-06`]] }
}

/** Local Berlin wall time to UTC. Seeded sessions are on weekdays, so the Sunday DST switch never hits them. */
const berlinTime = (date: string, hhmm: string): Date => {
  const [h, m] = hhmm.split(':').map(Number)
  return new Date(berlinMidnight(date).getTime() + (h * 60 + m) * 60_000)
}

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'

/** Like newSessionId, but the suffix is derived from course and start, so reseeding hits the same key. */
export const seedSessionId = (courseId: string, start: Date): string => {
  const hash = createHash('sha256').update(`${courseId}|${start.toISOString()}`).digest()
  const suffix = Array.from(hash.subarray(0, 6), (b) => ALPHABET[b % ALPHABET.length]).join('')
  return `${utcStamp(start)}-${suffix}`
}

export type SeedSession = { courseId: string; id: string; start: string; end: string; room: string; kind: Kind }

/** Weekly sessions of all courses in the semester containing `today`. */
export const sessionsFor = (today: Date, list: SeedCourse[] = courses): SeedSession[] => {
  const { start, end, breaks } = semesterOf(today)
  const out: SeedSession[] = []
  for (let d = day(start); d <= day(end); d.setUTCDate(d.getUTCDate() + 1)) {
    const date = iso(d)
    if (breaks.some(([from, to]) => date >= from && date <= to)) continue
    const weekday = d.getUTCDay()
    for (const course of list) {
      for (const slot of course.slots.filter((s) => s.weekday === weekday)) {
        const s = berlinTime(date, slot.from)
        out.push({
          courseId: course.id,
          id: seedSessionId(course.id, s),
          start: s.toISOString(),
          end: berlinTime(date, slot.to).toISOString(),
          room: slot.room,
          kind: slot.kind,
        })
      }
    }
  }
  return out
}

/** Cognito password policy of the user pool (infra/modules/auth): >= 12 chars, upper and lower case, a digit. */
export const isValidPassword = (pw: string): boolean =>
  pw.length >= 12 && /[a-z]/.test(pw) && /[A-Z]/.test(pw) && /\d/.test(pw)

export const testUserEmail = (i: number): string => `k6-${String(i).padStart(3, '0')}@${TEST_DOMAIN}`
