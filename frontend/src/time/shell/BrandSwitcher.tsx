import { useEffect, useId, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Check, ChevronDown, Layers } from 'lucide-react'
import { resolveImage } from '../../lib/api'
import { useBoot } from '../TimeProvider'
import { currentBrand, setBrand, showsSwitcher, type BrandChoice } from '../lib/brand'
import type { BrandOption } from '../lib/types'

/** A brand's logo, else its initial over its colour; all brands together have the layers. */
export function BrandMark({ brand }: { brand: Pick<BrandOption, 'name' | 'color' | 'logo'> | null }) {
  if (!brand) return <span aria-hidden className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-a-surface-2 text-a-text-2"><Layers size={13} /></span>
  const logo = resolveImage(brand.logo)
  if (logo) return <img src={logo} alt="" className="h-6 w-6 shrink-0 rounded-md object-cover" />
  return (
    <span aria-hidden className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-a-surface-2 text-xs font-semibold text-a-text"
      style={brand.color ? { boxShadow: `inset 0 -3px 0 ${brand.color}` } : undefined}>
      {brand.name.trim().charAt(0).toUpperCase() || '·'}
    </span>
  )
}

/**
 * Which brand the planner shows (owner 2026-12-01: "make a brand selection on top"): every brand of the organisation
 * together, or one — its tasks, its people, its set-up. It stands where the organisation's name stood in the top bar,
 * and only when there is more than one brand to choose from. Choosing one keeps it on this device and asks again for
 * everything on screen; the server decides what a brand shows.
 */
export function BrandSwitcher() {
  const { t } = useTranslation()
  const boot = useBoot()
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const listId = useId()
  const brands = boot.brands ?? []

  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', key, true)
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key, true) }
  }, [open])

  if (!showsSwitcher(brands)) return <span className="truncate text-a-text-2">{boot.organization.name}</span>

  const chosen: BrandChoice = boot.brand_id ?? (currentBrand() === 'all' ? 'all' : currentBrand())
  const brand = typeof chosen === 'number' ? brands.find(b => b.id === chosen) ?? null : null
  const name = brand ? brand.name : t('time.shell.brand_all', 'All brands')
  const choose = (next: BrandChoice) => {
    setOpen(false)
    if (next === chosen) return
    setBrand(next)
    void qc.resetQueries()
  }
  const option = (on: boolean) => `flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm focus-visible:outline-2 focus-visible:outline-a-accent ${on ? 'bg-a-accent/12 font-semibold text-a-text' : 'text-a-text hover:bg-a-surface-2'}`

  return (
    <div ref={box} data-brand-switcher="" data-brand={String(chosen)} className="relative min-w-0">
      <button type="button" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined} onClick={() => setOpen(v => !v)}
        aria-label={t('time.shell.brand_label', 'Brand: {{name}}. Choose another', { name })}
        className="inline-flex h-9 max-w-60 items-center gap-2 rounded-lg border border-a-border bg-a-surface px-2 text-sm font-medium text-a-text transition-colors hover:border-a-accent focus-visible:outline-2 focus-visible:outline-a-accent">
        <BrandMark brand={brand} />
        <span className="hidden truncate sm:inline">{name}</span>
        <ChevronDown size={14} aria-hidden className={`shrink-0 text-a-text-2 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-50 mt-1.5 w-72 max-w-[calc(100vw-1rem)] rounded-2xl border border-a-border bg-a-surface p-1.5 shadow-a-lg animate-a-pop">
          <p className="px-2.5 pb-1.5 pt-1 text-xs text-a-text-2">{t('time.shell.brand_line', 'What the planner shows: every brand together, or one brand’s tasks, people and set-up.')}</p>
          <ul id={listId} role="listbox" aria-label={t('time.shell.brand_choose', 'Choose a brand')}>
            {boot.all_brands !== false && (
              <li role="option" aria-selected={chosen === 'all'}>
                <button type="button" data-brand-option="all" onClick={() => choose('all')} className={option(chosen === 'all')}>
                  <BrandMark brand={null} />
                  <span className="min-w-0 flex-1 truncate">{t('time.shell.brand_all', 'All brands')}</span>
                  {chosen === 'all' && <Check size={15} aria-hidden className="shrink-0 text-a-accent-text" />}
                </button>
              </li>
            )}
            {brands.map(b => (
              <li key={b.id} role="option" aria-selected={chosen === b.id}>
                <button type="button" data-brand-option={b.id} onClick={() => choose(b.id)} className={option(chosen === b.id)}>
                  <BrandMark brand={b} />
                  <span className="min-w-0 flex-1 truncate">{b.name}</span>
                  {b.is_default && <span className="shrink-0 text-xs text-a-text-2">{t('time.shell.brand_default', 'Main')}</span>}
                  {chosen === b.id && <Check size={15} aria-hidden className="shrink-0 text-a-accent-text" />}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
