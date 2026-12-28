import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isSessionId } from '../backend/shared/keys.ts'
import { sebCourses } from './seb-courses.ts'
import {
  courses,
  isValidPassword,
  personKey,
  programs,
  seedSessionId,
  semesterOf,
  sessionsFor,
  staff,
  TEST_USER_SEMESTER,
  testUserEmail,
} from './seed-plan.ts'

test('semester follows the date', () => {
  assert.deepEqual(semesterOf(new Date('2026-11-04T00:00:00Z')).start, '2026-10-01')
  assert.deepEqual(semesterOf(new Date('2027-01-15T00:00:00Z')).start, '2026-10-01')
  assert.deepEqual(semesterOf(new Date('2027-05-01T00:00:00Z')).start, '2027-03-16')
})

test('session ids are deterministic and valid', () => {
  const start = new Date('2026-11-02T07:00:00Z')
  const id = seedSessionId('seb-3-datenbanken-1', start)
  assert.equal(id, seedSessionId('seb-3-datenbanken-1', start))
  assert.notEqual(id, seedSessionId('seb-3-signalverarbeitung-2', start))
  assert.ok(isSessionId(id), id)
})

test('sessions are weekly, in local time, unique and skip the Christmas break', () => {
  const sessions = sessionsFor(new Date('2026-11-04T00:00:00Z'))
  const wib = sessions.filter((s) => s.courseId === 'wib-3-datenbanken')
  // Tuesday 2026-11-03 14:00 CET = 13:00Z, Tuesday 2026-10-06 14:00 CEST = 12:00Z
  assert.ok(wib.some((s) => s.start === '2026-11-03T13:00:00.000Z' && s.end === '2026-11-03T14:30:00.000Z'))
  assert.ok(wib.some((s) => s.start === '2026-10-06T12:00:00.000Z'))
  assert.ok(!sessions.some((s) => s.start >= '2026-12-23' && s.start < '2027-01-07'))
  assert.equal(new Set(sessions.map((s) => `${s.courseId}/${s.id}`)).size, sessions.length)
  assert.ok(sessions.every((s) => s.start < s.end))
  assert.deepEqual(sessionsFor(new Date('2026-11-04T00:00:00Z')), sessions)
})

test('seed data fits the API contract', () => {
  assert.ok(courses.every((c) => /^[a-z0-9-]{1,64}$/.test(c.id)))
  assert.equal(new Set(courses.map((c) => c.id)).size, courses.length)
  assert.ok(courses.every((c) => c.shortName.length <= 20 && c.name.length <= 120))
  assert.ok(courses.every((c) => c.semester <= programs.find((p) => p.id === c.programId)!.semesters))
  assert.ok(courses.every((c) => staff.some((s) => s.key === c.lecturer && s.group === 'lecturer')))
  assert.ok(courses.filter((c) => c.programId === 'seb' && c.semester === TEST_USER_SEMESTER).length >= 4)
  assert.equal(new Set(staff.map((s) => s.email)).size, staff.length)
  assert.equal(testUserEmail(7), 'k6-007@loadtest.example.com')
})

test('SEB courses come from the Modulhandbuch, with all lecturers named', () => {
  const seb = courses.filter((c) => c.programId === 'seb')
  assert.equal(seb.length, sebCourses.length)
  const db1 = seb.find((c) => c.shortName === 'H3.1')!
  assert.equal(db1.id, 'seb-3-datenbanken-1')
  assert.equal(db1.lecturerName, 'Prof. Dr. Thomas F., Jochen S.')
  assert.equal(db1.lecturer, 'thomas-f')
  assert.equal(personKey('Prof. Dr.-Ing. Andreas H.'), 'andreas-h')
  assert.equal(personKey('Prof. Dr. rer. nat. Nicole O.'), 'nicole-o')
  assert.ok(staff.some((s) => s.email === 'thomas.f@loadtest.example.com' && s.name === 'Prof. Dr. Thomas F.'))
  // Only first name and initial of the last name, never a full last name
  assert.ok(sebCourses.every((c) => c.lecturers.every((n) => / \p{Lu}\.$/u.test(n))))
})

test('generated timetable: no overlaps within a semester or for a lecturer', () => {
  const taken = new Map<string, string>()
  for (const c of courses.filter((c) => c.programId === 'seb')) {
    const people = sebCourses.find((s) => s.code === c.shortName)!.lecturers.map(personKey)
    for (const slot of c.slots) {
      for (const who of [`semester-${c.semester}`, ...people]) {
        const key = `${who}|${slot.weekday}|${slot.from}`
        assert.ok(!taken.has(key), `${c.shortName} clashes with ${taken.get(key)} at ${key}`)
        taken.set(key, c.shortName)
      }
    }
  }
})

test('password check matches the user pool policy', () => {
  assert.ok(isValidPassword('Example2026Pass'))
  assert.ok(!isValidPassword('ExamplePassword')) // no digit
  assert.ok(!isValidPassword('example2026pass')) // no upper case
  assert.ok(!isValidPassword('Example2026')) // 11 chars
})
