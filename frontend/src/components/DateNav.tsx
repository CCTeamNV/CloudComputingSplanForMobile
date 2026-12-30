import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** Arrows, "Heute" and date picker of the plan and the lecturer view. */
export function DateNav({
  heading,
  unit,
  day,
  min,
  isToday,
  hidden,
  onMove,
  onDay,
  onToday,
  children,
}: {
  heading: ReactNode
  unit: 'day' | 'week'
  /** `yyyy-MM-dd`, shown in the picker */
  day: string
  /** Earliest day; the back arrow stops at the period that contains today. */
  min?: string
  isToday: boolean
  hidden?: boolean
  onMove: (n: number) => void
  onDay: (day: string) => void
  onToday: () => void
  children?: ReactNode
}) {
  return (
    <>
      <div className="flex items-center gap-1">
        <Button
          size="icon"
          variant="ghost"
          className={cn(hidden && 'invisible')}
          aria-label={unit === 'day' ? 'Vorheriger Tag' : 'Vorherige Woche'}
          disabled={min !== undefined && isToday}
          onClick={() => onMove(-1)}
        >
          <ChevronLeft aria-hidden />
        </Button>
        {heading}
        <Button
          size="icon"
          variant="ghost"
          className={cn(hidden && 'invisible')}
          aria-label={unit === 'day' ? 'Nächster Tag' : 'Nächste Woche'}
          onClick={() => onMove(1)}
        >
          <ChevronRight aria-hidden />
        </Button>
      </div>

      <div className="flex items-center justify-between gap-2">
        <div className={cn('flex gap-2', hidden && 'invisible')}>
          <Button size="sm" variant="outline" disabled={isToday} onClick={onToday}>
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
              min={min}
              // A typed date ignores `min`.
              onChange={(e) => e.target.value && onDay(min && e.target.value < min ? min : e.target.value)}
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
        {children}
      </div>
    </>
  )
}
