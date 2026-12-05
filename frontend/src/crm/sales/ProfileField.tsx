import { useState, type ChangeEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, ChevronDown, Sparkles, Undo2, X } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { TipToggle } from '../settings/formKit'
import { IconButton } from '../ui/IconButton'
import { InfoTip } from '../ui/InfoTip'
import { SALES_FIELD } from './assistantData'
import { EvidenceList, StateMark, StatePill } from './profileParts'
import { effectiveValue, fieldShape, rowsFor, type Evidence, type FieldState, type Fields, type Profile, type Suggestion } from './salesProfile'

/**
 * One field of the business profile, edited where it stands (round 6): its label with a state mark and an (i) saying
 * what the assistant uses it for; the value; where a saved value came from; the switch that lets the website chat tell
 * it; and, when a capture found something else, the suggestion under it — the current text above, the AI's below, to
 * use or to dismiss. Nothing here writes a value by itself: a suggestion is taken only when its button is pressed.
 */
export function ProfileField({ id, name, profile, fields, state, canEdit, refused, evidence, suggestion, suggestionOpen = false, dismissing = false, share, onChange, onUse, onDismiss, onShare }: {
  id: string
  name: string
  profile: Profile
  /** What the fields hold on screen (the saved CRM values under what was typed). */
  fields: Fields
  state: FieldState
  canEdit: boolean
  /** The save refused this field (a website that is no public address): marked, with its sentence. */
  refused: boolean
  evidence: Evidence[]
  suggestion?: Suggestion
  /** How the suggestion is first shown: open (an empty field, or while reviewing), else folded into its chip. */
  suggestionOpen?: boolean
  /** A dismissal is on its way: the suggestion's buttons wait. */
  dismissing?: boolean
  /** Whether the website chat may tell this fact; undefined where the switch is not offered. */
  share?: boolean
  onChange: (value: string) => void
  onUse: () => void
  onDismiss: () => void
  onShare: (on: boolean) => void
}) {
  const { t } = useTranslation()
  const label = t(`crm.sales.profile.fields.${name}`)
  const shape = fieldShape(name)
  // Empty here, the box shows what the assistant reads instead (Content Planner's or the brand's own value) to edit from.
  const fallback = effectiveValue(profile, {}, name)
  const value = fields[name] ?? fallback
  const overriding = Boolean(profile.inherited[name] && fields[name]?.trim())
  const describedBy = [refused ? `${id}-error` : '', shape.hint ? `${id}-hint` : ''].filter(Boolean).join(' ') || undefined
  const attrs = {
    id, readOnly: !canEdit, value, maxLength: shape.max, placeholder: fallback || (shape.url ? 'example.com' : undefined),
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(event.target.value),
    'aria-invalid': refused || undefined, 'aria-describedby': describedBy,
    className: `${SALES_FIELD} ${refused ? 'border-a-danger' : state === 'edited' ? 'border-a-st-pending/60' : ''}`,
  }
  return (
    <div data-field={name} data-state={state} className="min-w-0 space-y-1.5">
      <div className="flex min-h-6 flex-wrap items-center gap-x-1.5 gap-y-1">
        <StateMark state={state} />
        <label htmlFor={id} className="text-sm font-medium text-a-text">{label}</label>
        <InfoTip text={t(`crm.sales.profile.use.${name}`)} />
        <span className="ml-auto flex items-center gap-1.5">
          <StatePill state={state} />
          {overriding && canEdit && (
            <IconButton icon={Undo2} size="sm" label={t('crm.wizard.restore_planner')} onClick={() => onChange('')} />
          )}
        </span>
      </div>
      {shape.input
        ? <input {...attrs} type="text" inputMode={shape.url ? 'url' : 'text'} />
        : <textarea {...attrs} rows={rowsFor(value)} className={`${attrs.className} crm-set-text block resize-y`} />}
      {refused && <p id={`${id}-error`} role="alert" className="text-xs text-a-danger">{t(shape.url ? 'crm.wizard.errors.capture_bad_website' : 'crm.sales.profile.refused')}</p>}
      {shape.hint && <p id={`${id}-hint`} className="text-xs leading-relaxed text-a-text-2">{t(`crm.wizard.${name}_hint`)}</p>}
      {evidence.length > 0 && <EvidenceList sources={evidence} />}
      {share !== undefined && (
        <TipToggle label={t('crm.sales.profile.share')} tip={t('crm.sales.profile.share_tip')} checked={share} disabled={!canEdit} onChange={onShare} />
      )}
      {suggestion && <FieldSuggestion id={id} name={name} label={label} suggestion={suggestion} startOpen={suggestionOpen} busy={dismissing} onUse={onUse} onDismiss={onDismiss} />}
    </div>
  )
}

/**
 * What a capture found for a field. Under an empty field it stands open, with Use and Dismiss. Beside a field somebody
 * already filled it is one small chip — the person's own text stays where it is — that opens when pressed. Use puts it
 * into the field as an unsaved edit; Dismiss sets it aside on the server, for the whole team.
 */
function FieldSuggestion({ id, name, label, suggestion, startOpen, busy, onUse, onDismiss }: {
  id: string; name: string; label: string; suggestion: Suggestion; startOpen: boolean; busy: boolean; onUse: () => void; onDismiss: () => void
}) {
  const { t } = useTranslation()
  // Null until the person folds or opens it: until then it follows the field (and "Review them", which opens all).
  const [chosen, setChosen] = useState<boolean | null>(null)
  const open = chosen ?? startOpen
  const body = `${id}-suggestion`
  const toggle = (
    <button type="button" aria-expanded={open} aria-controls={open ? body : undefined} onClick={() => setChosen(!open)}
      aria-label={t(open ? 'crm.sales.profile.suggestion_hide' : 'crm.sales.profile.suggestion_show', { field: label })}
      className={`crm-ai-text inline-flex min-h-7 items-center gap-1.5 rounded-full text-xs font-semibold focus-visible:outline-2 focus-visible:outline-a-accent ${open ? '' : 'crm-ai-border border bg-a-surface-2/50 px-2.5 hover:bg-a-surface-2'}`}>
      <Sparkles size={13} aria-hidden className="shrink-0" />{t('crm.wizard.ai_suggestion')}
      <ChevronDown size={13} aria-hidden className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
  )
  if (!open) return <div data-suggestion={name} data-open="false">{toggle}</div>
  return (
    <div data-suggestion={name} data-open="true" className="crm-ai-border space-y-2 rounded-xl border bg-a-surface-2/50 p-3 animate-a-fade">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <span className="flex min-w-0 flex-1 items-center">{toggle}</span>
        <span className="flex shrink-0 items-center gap-1.5">
          <Button type="button" size="sm" variant="ghost" disabled={busy} aria-label={t('crm.sales.profile.dismiss_field', { field: label })} onClick={onDismiss}>
            <X size={14} aria-hidden />{t('crm.sales.profile.dismiss')}
          </Button>
          <Button type="button" size="sm" className="crm-ai-fill" disabled={busy} aria-label={t('crm.wizard.use_field', { field: label })} onClick={onUse}>
            <Check size={14} aria-hidden />{t('crm.sales.profile.use_it')}
          </Button>
        </span>
      </div>
      <p id={body} className="max-h-56 overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed crm-ai-text [overflow-wrap:anywhere]">{suggestion.value}</p>
      {suggestion.sources.length > 0 && <EvidenceList sources={suggestion.sources} />}
    </div>
  )
}
