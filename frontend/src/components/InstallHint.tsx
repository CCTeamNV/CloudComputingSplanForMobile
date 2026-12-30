import { Smartphone } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { isAndroid, isIos, isStandalone } from '@/lib/platform'

const DISMISSED = 'splan.installHint' // per device, stays after logout

const dismissed = () => {
  try {
    return localStorage.getItem(DISMISSED) !== null
  } catch {
    return false
  }
}

function Steps({ platform }: { platform: 'ios' | 'android' }) {
  return (
    <ol className="list-decimal space-y-1 pl-5 text-sm">
      {platform === 'ios' ? (
        <>
          <li>Öffne diese Seite in Safari.</li>
          <li>Tippe auf „…“ und dann auf „Teilen“. In älteren Versionen siehst du das Teilen-Symbol direkt.</li>
          <li>Wähle „Zum Home-Bildschirm“ (eventuell nach unten scrollen) und tippe auf „Hinzufügen“.</li>
        </>
      ) : (
        <>
          <li>Öffne das Menü deines Browsers (⋮ oder ☰).</li>
          <li>
            Wähle „App installieren“ oder „Zum Startbildschirm hinzufügen“. Im Samsung-Browser steht es unter „Seite
            hinzufügen zu“.
          </li>
          <li>Bestätige mit „Installieren“ oder „Hinzufügen“.</li>
        </>
      )}
    </ol>
  )
}

/** Permanent instructions on the account page. */
export function InstallSection() {
  return (
    <div className="space-y-3 border-t pt-6">
      <h3 className="font-medium">App auf den Homescreen legen</h3>
      <p className="text-sm text-muted-foreground">
        Dann öffnet sich SPLAN Mobile wie eine normale App. Einen Eintrag im App Store oder Play Store gibt es nicht.
      </p>
      {!isAndroid && (
        <div className="space-y-1">
          <h4 className="text-sm font-medium">iPhone und iPad</h4>
          <Steps platform="ios" />
        </div>
      )}
      {!isIos && (
        <div className="space-y-1">
          <h4 className="text-sm font-medium">Android</h4>
          <Steps platform="android" />
        </div>
      )}
    </div>
  )
}

/** Hint above the plan, only on phones and until it is installed or dismissed (#85). */
export function InstallBanner() {
  const [hidden, setHidden] = useState(() => !(isIos || isAndroid) || isStandalone() || dismissed())
  if (hidden) return null
  const dismiss = () => {
    setHidden(true)
    try {
      localStorage.setItem(DISMISSED, '1')
    } catch {
      // private mode: hidden until the next visit
    }
  }
  return (
    <details className="rounded-lg border bg-muted px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium">
        <Smartphone aria-hidden className="mr-1.5 inline size-4" />
        App auf den Homescreen legen
      </summary>
      <div className="space-y-3 pt-3 pb-1">
        <Steps platform={isIos ? 'ios' : 'android'} />
        <p className="text-sm text-muted-foreground">Die Anleitung findest du auch unter „Konto“.</p>
        <Button size="sm" variant="outline" onClick={dismiss}>
          Nicht mehr anzeigen
        </Button>
      </div>
    </details>
  )
}
