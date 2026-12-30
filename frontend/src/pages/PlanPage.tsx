import { CalendarDays, ChevronLeft, ChevronRight, CircleX, History, MapPinned } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import {
  addDays,
  cachedSchedule,
  berlinDay,
  berlinTime,
  currentOrNext,
  KIND,
  loadSchedule,
  nextAfter,
  overview,
  recentlyChanged,
  sessionsOn,
  weekDays,
  type PublicSession,
} from '@/api/schedule'
import { InstallBanner } from '@/components/InstallHint'
import { Button } from '@/components/ui/button'
import { swipeStep } from '@/lib/swipe'
import { cn } from '@/lib/utils'

const dayTitle = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const dayShort = new Intl.DateTimeFormat('de-DE', {
  weekday: 'short',
  day: 'numeric',
  month: 'numeric',
  timeZone: 'UTC',
})
// Days are `yyyy-MM-dd`; noon UTC formats as that same calendar day everywhere.
const asDate = (day: string) => new Date(`${day}T12:00:00Z`)
const savedFormat = new Intl.DateTimeFormat('de-DE', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Berlin',
})

/** Day a push message links to (`/?day=2026-12-14`, public/push-sw.js). */
const linkedDay = (search: string): string | undefined => {
  const day = new URLSearchParams(search).get('day') ?? ''
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day)) ? day : undefined
}

const WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag']
const VIEWS = { day: 'Tag', week: 'Woche', all: 'Übersicht' }

type Load = { state: 'loading' } | { state: 'error' } | { state: 'ok'; sessions: PublicSession[]; savedAt?: string }

function SessionCard({
  s,
  highlight,
  compact,
  now,
}: {
  s: PublicSession
  highlight?: string
  compact?: boolean
  now: Date
}) {
  // Every marking has an icon and a word, never colour alone (WCAG 1.4.1); no opacity, to keep AA contrast.
  return (
    <li
      className={cn(
        'rounded-lg border p-3',
        highlight && 'border-primary ring-1 ring-primary',
        s.cancelled
          ? 'border-destructive/60 bg-destructive/5'
          : s.originalRoom && 'border-amber-500 bg-amber-50 dark:border-amber-500/60 dark:bg-amber-950/40',
        compact && 'p-2',
      )}
    >
      <p className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
        <span className={cn(s.cancelled && 'line-through')}>
          {berlinTime(s.start)} – {berlinTime(s.end)}
        </span>
        {highlight && <span className="text-xs font-medium text-primary">{highlight}</span>}
      </p>
      <p className={cn('font-medium', s.cancelled && 'line-through')}>{s.courseName}</p>
      {s.cancelled ? (
        <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-destructive">
          <CircleX aria-hidden className="size-4 shrink-0" />
          Fällt aus
          <span className="font-normal text-muted-foreground line-through">Raum {s.room}</span>
        </p>
      ) : s.originalRoom ? (
        <p className="mt-0.5 flex items-start gap-1.5 text-sm font-medium">
          <MapPinned aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>
            Raumänderung: {s.room}
            <span className="font-normal text-muted-foreground">
              , vorher <span className="line-through">{s.originalRoom}</span>
            </span>
          </span>
        </p>
      ) : (
        <p className="text-sm">
          Raum {s.room}
          {!compact && <span className="text-muted-foreground"> · {KIND[s.kind] ?? s.kind}</span>}
        </p>
      )}
      {recentlyChanged(s, now) && (
        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
          <History aria-hidden className="size-3.5 shrink-0" />
          Kürzlich geändert
        </p>
      )}
    </li>
  )
}

/** The timetable without dates (#94); a tap opens the day of the next session. */
function Overview({ sessions, now, onOpen }: { sessions: PublicSession[]; now: Date; onOpen: (day: string) => void }) {
  const { weekly, single } = overview(sessions, now)
  const row = (s: PublicSession, when: string, extra: string) => (
    <li key={`${s.courseId}/${s.id}`}>
      <button
        type="button"
        className="block w-full rounded-lg border p-2 text-left"
        onClick={() => onOpen(berlinDay(s.start))}
      >
        <span className="block text-sm text-muted-foreground">{when}</span>
        <span className={cn('block font-medium', s.cancelled && 'line-through')}>{s.courseName}</span>
        <span className="block text-sm">
          {s.cancelled && <span className="font-medium text-destructive">Fällt aus · </span>}
          {KIND[s.kind] ?? s.kind} · {extra}
        </span>
      </button>
    </li>
  )
  const time = (s: PublicSession) => `${berlinTime(s.start)} – ${berlinTime(s.end)}`
  if (!weekly.length && !single.length) return <p className="text-sm text-muted-foreground">Keine Termine mehr.</p>
  return (
    <div className="space-y-4">
      {WEEKDAYS.map((name, weekday) => {
        const slots = weekly.filter((w) => w.weekday === weekday)
        return (
          slots.length > 0 && (
            <div key={name}>
              <h3 className="mb-2 text-sm font-medium">{name}</h3>
              <ul className="space-y-2">
                {slots.map(({ next, count }) =>
                  row(
                    next,
                    time(next),
                    `Raum ${next.originalRoom ?? next.room} · noch ${count} ${count === 1 ? 'Termin' : 'Termine'}`,
                  ),
                )}
              </ul>
            </div>
          )
        )
      })}
      {single.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-medium">Einzeltermine</h3>
          <ul className="space-y-2">
            {single.map((s) => row(s, `${dayTitle.format(asDate(berlinDay(s.start)))}, ${time(s)}`, `Raum ${s.room}`))}
          </ul>
        </div>
      )}
    </div>
  )
}

export default function PlanPage() {
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [reload, setReload] = useState(0)
  const [now] = useState(() => new Date())
  const today = berlinDay(now)
  const [day, setDay] = useState(() => linkedDay(location.search) ?? today)
  const [view, setView] = useState<keyof typeof VIEWS>('day')
  const touch = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    loadSchedule()
      .then((sessions) => setLoad({ state: 'ok', sessions }))
      .catch(() => {
        // Offline (or the API is down): the last loaded plan, marked with its age (#35).
        const cached = cachedSchedule()
        setLoad(cached ? { state: 'ok', ...cached } : { state: 'error' })
      })
  }, [reload])

  const step = view === 'day' ? 1 : 7
  const move = (n: number) => view !== 'all' && setDay((d) => addDays(d, n * step))
  const days = view === 'week' ? weekDays(day) : [day]
  const sessions = load.state === 'ok' ? load.sessions : []
  const highlight = currentOrNext(sessions, now)
  // Nothing (left) in the visible days: offer the next session (#88). A week ends on Sunday, shown or not.
  const done =
    days.every((d) => sessionsOn(sessions, d).length === 0) || (view === 'day' && day === today && !highlight)
  const next = done ? nextAfter(sessions, view === 'day' ? day : addDays(days[0], 6)) : undefined

  return (
    <section
      aria-labelledby="plan-heading"
      className="space-y-4"
      // Swipe left/right to change the day (or week) on touch devices.
      onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
      onTouchEnd={(e) => {
        const { clientX, clientY } = e.changedTouches[0]
        const swipe = touch.current ? swipeStep(clientX - touch.current.x, clientY - touch.current.y) : 0
        if (swipe) move(swipe)
        touch.current = null
      }}
    >
      <InstallBanner />
      <div className="flex items-center gap-1">
        <Button
          size="icon"
          variant="ghost"
          className={cn(view === 'all' && 'invisible')}
          aria-label={view === 'day' ? 'Vorheriger Tag' : 'Vorherige Woche'}
          onClick={() => move(-1)}
        >
          <ChevronLeft aria-hidden />
        </Button>
        <h2 id="plan-heading" className="flex-1 text-center text-base font-medium" aria-live="polite">
          {view === 'all'
            ? 'Alle Termine'
            : view === 'day'
              ? dayTitle.format(asDate(day))
              : `${dayShort.format(asDate(days[0]))} – ${dayShort.format(asDate(days[4]))}`}
        </h2>
        <Button
          size="icon"
          variant="ghost"
          className={cn(view === 'all' && 'invisible')}
          aria-label={view === 'day' ? 'Nächster Tag' : 'Nächste Woche'}
          onClick={() => move(1)}
        >
          <ChevronRight aria-hidden />
        </Button>
      </div>

      <div className="flex items-center justify-between gap-2">
        <div className={cn('flex gap-2', view === 'all' && 'invisible')}>
          <Button size="sm" variant="outline" disabled={days.includes(today)} onClick={() => setDay(today)}>
            Heute
          </Button>
          {/* The native date input lies invisibly over the icon, so every device shows its own picker (#98). */}
          <span className="relative flex size-7 items-center justify-center rounded-md border focus-within:ring-3 focus-within:ring-ring/50">
            <CalendarDays aria-hidden className="size-4" />
            <input
              type="date"
              aria-label="Datum auswählen"
              className="absolute inset-0 size-full cursor-pointer opacity-0"
              value={day}
              onChange={(e) => e.target.value && setDay(e.target.value)}
              onClick={(e) => {
                // Desktop browsers only open the picker from their own (here invisible) icon.
                try {
                  e.currentTarget.showPicker()
                } catch {
                  // Not supported: the date can still be typed.
                }
              }}
            />
          </span>
        </div>
        <div role="group" aria-label="Ansicht" className="flex rounded-lg border p-0.5">
          {(Object.keys(VIEWS) as (keyof typeof VIEWS)[]).map((v) => (
            <Button
              key={v}
              size="sm"
              variant={view === v ? 'secondary' : 'ghost'}
              aria-pressed={view === v}
              onClick={() => setView(v)}
            >
              {VIEWS[v]}
            </Button>
          ))}
        </div>
      </div>

      {load.state === 'ok' && load.savedAt && (
        <p role="status" className="rounded-md border bg-muted px-3 py-2 text-sm">
          Nicht aktuell: Stand von {savedFormat.format(new Date(load.savedAt))}. Ausfälle und Raumänderungen seitdem
          fehlen.{' '}
          <button
            type="button"
            className="font-medium underline underline-offset-4"
            onClick={() => setReload((n) => n + 1)}
          >
            Neu laden
          </button>
        </p>
      )}

      {load.state === 'error' ? (
        <div role="alert" className="space-y-2 rounded-md border p-4 text-sm">
          <p>Dein Plan konnte nicht geladen werden.</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setLoad({ state: 'loading' })
              setReload((n) => n + 1)
            }}
          >
            Erneut versuchen
          </Button>
        </div>
      ) : load.state === 'loading' ? (
        <p className="text-sm text-muted-foreground" aria-live="polite">
          Lädt …
        </p>
      ) : sessions.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Du hast noch keine Kurse abonniert.{' '}
          <Link to="/courses" className="font-medium text-foreground underline underline-offset-4">
            Kurse suchen
          </Link>
        </p>
      ) : view === 'all' ? (
        <Overview
          sessions={sessions}
          now={now}
          onOpen={(d) => {
            setDay(d)
            setView('day')
          }}
        />
      ) : (
        <div className={cn(view === 'week' && 'space-y-4')}>
          {days.map((d) => {
            const list = sessionsOn(sessions, d)
            return (
              <div key={d}>
                {view === 'week' && (
                  <h3 className={cn('mb-2 text-sm font-medium', d === today && 'text-primary')}>
                    {dayTitle.format(asDate(d))}
                  </h3>
                )}
                {list.length === 0 ? (
                  <p
                    className={
                      view === 'week' ? 'text-sm text-muted-foreground' : 'pt-4 text-center text-lg font-medium'
                    }
                  >
                    {view === 'week'
                      ? 'Keine Termine'
                      : d === today
                        ? 'Heute hast du frei.'
                        : 'An diesem Tag hast du frei.'}
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {list.map((s) => (
                      <SessionCard
                        key={`${s.courseId}/${s.id}`}
                        s={s}
                        compact={view === 'week'}
                        now={now}
                        highlight={
                          s === highlight ? (s.start <= now.toISOString() ? 'Jetzt' : 'Als Nächstes') : undefined
                        }
                      />
                    ))}
                  </ul>
                )}
              </div>
            )
          })}
          {/* Plain text, not a card: it must not look like a session of the visible day. */}
          {next && (
            <button
              type="button"
              className="mt-2 block w-full py-2 text-center text-sm text-muted-foreground"
              onClick={() => setDay(berlinDay(next.start))}
            >
              Nächster Termin:{' '}
              <span className="underline underline-offset-4">
                {dayTitle.format(asDate(berlinDay(next.start)))}, {berlinTime(next.start)}
              </span>
              <span className="block">{next.courseName}</span>
            </button>
          )}
        </div>
      )}
    </section>
  )
}
