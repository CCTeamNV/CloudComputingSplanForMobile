import { useEffect, useState } from 'react'
import { catalogFile } from '@/api/catalog'
import { berlinTime, KIND, type PublicSession } from '@/api/schedule'

const dayFormat = new Intl.DateTimeFormat('de-DE', {
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'Europe/Berlin',
})

/** Upcoming sessions of one course, also without a subscription (#89). */
export default function CourseSessions({ courseId }: { courseId: string }) {
  const [sessions, setSessions] = useState<PublicSession[] | 'loading' | 'error'>('loading')

  useEffect(() => {
    const now = Date.now()
    catalogFile<PublicSession[]>(`sessions/${courseId}.json`)
      .then((all) =>
        setSessions(all.filter((s) => Date.parse(s.end) > now).sort((a, b) => a.start.localeCompare(b.start))),
      )
      .catch(() => setSessions('error'))
  }, [courseId])

  if (sessions === 'loading') {
    return (
      <p className="text-sm text-muted-foreground" aria-live="polite">
        Lädt …
      </p>
    )
  }
  if (sessions === 'error') {
    return (
      <p role="alert" className="text-sm text-destructive">
        Die Termine konnten nicht geladen werden.
      </p>
    )
  }
  if (sessions.length === 0) return <p className="text-sm text-muted-foreground">Keine kommenden Termine.</p>
  return (
    <ul className="space-y-2 text-sm">
      {sessions.map((s) => (
        <li key={s.id}>
          <span className={s.cancelled ? 'line-through' : undefined}>
            {dayFormat.format(new Date(s.start))}, {berlinTime(s.start)} – {berlinTime(s.end)}
            <span className="block text-muted-foreground">
              Raum {s.room} · {KIND[s.kind] ?? s.kind}
            </span>
          </span>
          {s.cancelled && <span className="font-medium text-destructive">Fällt aus</span>}
        </li>
      ))}
    </ul>
  )
}
