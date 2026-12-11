import { Clock3, Settings2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { WeatherIcon } from '../../components/WeatherIcon'
import { useNow } from '../../hooks/useNow'
import { degrees, weatherKind, weatherWords, type Pulse } from '../../lib/venuePulse'

export function PlanDateline({ zone, chooseZone, weather }: { zone: string; chooseZone: boolean; weather?: Pulse['weather'] }) {
  const { t, i18n } = useTranslation()
  const now = useNow(10000)
  const locale = i18n.language || 'en'
  const date = now.toLocaleDateString(locale, { timeZone: zone, weekday: 'short', day: 'numeric', month: 'short' })
  const time = now.toLocaleTimeString(locale, { timeZone: zone, hour: 'numeric', minute: '2-digit' })
  const clockLabel = t('content.launch.planning_clock', 'Planning time: {{zone}}', { zone })
  const conditions = weatherWords(weather?.current.code)
  const weatherName = t(`workspace.pulse.weather.${conditions.key}`, conditions.en)
  const forecast = weather?.today
    ? t('workspace.pulse.high_low', 'H {{max}} L {{min}}', { max: degrees(weather.today.max), min: degrees(weather.today.min) })
    : ''
  const weatherLabel = [weatherName, forecast].filter(Boolean).join(' · ')
  const zoneLabel = t('content.launch.choose_zone', 'Choose a time zone')
  return (
    <div className="c-plan-pulse flex flex-wrap items-center gap-x-3 text-xs text-a-text-2">
      <span>{date}</span>
      <span className="inline-flex items-center gap-1.5 tabular-nums" title={clockLabel}>
        <Clock3 size={13} aria-hidden />{time}
        {chooseZone
          ? <Link to="/content/settings" aria-label={zoneLabel} title={zoneLabel} className="inline-flex items-center gap-1 rounded px-1 py-1 font-semibold text-a-accent-text hover:bg-a-surface-2">{zone}<Settings2 size={12} aria-hidden /></Link>
          : <span>{zone}</span>}
      </span>
      {weather && <span className="inline-flex items-center gap-1" title={weatherLabel}>
        <WeatherIcon kind={weatherKind(weather.current.code)} night={!weather.current.is_day} size={19} />
        <span className="sr-only">{weatherLabel} </span>{degrees(weather.current.temp)}{weather.units.temp}
      </span>}
    </div>
  )
}
