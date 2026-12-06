import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BookOpen, FileText, Globe2, Search, Upload, X } from 'lucide-react'
import { Notice } from '../../workspace/ui/Notice'
import { IconButton } from '../ui/IconButton'
import { SALES_FIELD } from './assistantData'
import { EvidenceList } from './profileParts'
import { addFiles, fileKey, type Capture, type Limits, type Profile, type Sources } from './salesProfile'

/**
 * What "Fill with AI" reads (round 6: in a panel beside the profile, no longer the first step of a wizard): the
 * brand's public website, uploaded documents, the chatbot's own knowledge and a public web search — the same limits,
 * errors and warnings as before. It only collects the choice; the editor starts the capture and shows what came back.
 */
export function ProfileSources({ value, onChange, limits, knowledge, website, disabled, capture, error }: {
  value: Sources
  onChange: (value: Sources) => void
  limits?: Limits
  knowledge?: Profile['knowledge']
  website?: string
  disabled: boolean
  capture: Capture | null | undefined
  error?: string
}) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const [dragging, setDragging] = useState(false)
  const [problem, setProblem] = useState('')
  const fileError = problem ? t(`crm.wizard.errors.${problem}`) : ''
  const update = (next: Partial<Sources>) => onChange({ ...value, ...next })
  const append = (incoming: File[]) => {
    if (!limits || disabled || incoming.length === 0) return
    const result = addFiles(value.files, incoming, limits)
    setProblem(result.error ?? '')
    update({ files: result.files })
  }
  const formats = limits?.extensions.map(extension => extension.toUpperCase()).join(', ')
  const megabytes = (bytes: number) => new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(bytes / 1048576)
  const hasKnowledge = Boolean(knowledge && (knowledge.answers || knowledge.documents))
  const BOX = 'rounded-xl border border-a-border bg-a-surface-2/60 p-3'
  const CHIP = 'grid h-7 w-7 shrink-0 place-items-center rounded-lg'
  return (
    <div className="space-y-3">
      <div className={`${BOX} space-y-2`}>
        <label htmlFor={`${id}-website`} className="flex items-center gap-2 text-sm font-semibold text-a-text">
          <span aria-hidden className={`${CHIP} bg-a-accent/12 text-a-accent-text`}><Globe2 size={15} /></span>{t('crm.wizard.website')}
        </label>
        <input id={`${id}-website`} className={SALES_FIELD} value={value.website} disabled={disabled}
          placeholder="example.com" type="text" inputMode="url" maxLength={2000} autoComplete="url"
          onChange={event => update({ website: event.target.value })} />
        <p className="text-xs leading-relaxed text-a-text-2">{t('crm.wizard.website_depth')}</p>
        {website && !value.website && (
          <button type="button" className="text-left text-xs font-semibold text-a-accent-text hover:underline"
            onClick={() => update({ website })} disabled={disabled}>{t('crm.wizard.use_website')}</button>
        )}
      </div>

      <div className="space-y-2">
        <div
          onDragOver={event => {
            if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); if (!disabled) setDragging(true) }
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={event => { event.preventDefault(); setDragging(false); append(Array.from(event.dataTransfer.files)) }}
          className={`rounded-xl border border-dashed p-3 transition-colors ${dragging ? 'border-a-accent bg-a-accent/10' : 'border-a-border bg-a-surface-2/60'}`}>
          <label className="block cursor-pointer space-y-2 rounded-lg text-sm text-a-text focus-within:outline-2 focus-within:outline-a-accent">
            <span className="flex items-center gap-2 font-semibold">
              <span aria-hidden className={`${CHIP} bg-a-st-progress/12 text-a-st-progress`}><Upload size={15} /></span>{t('crm.wizard.upload')}
            </span>
            <input className="sr-only" type="file" multiple disabled={!limits || disabled}
              accept={limits?.extensions.map(extension => `.${extension}`).join(',')}
              onChange={event => { append(Array.from(event.target.files ?? [])); event.target.value = '' }} />
            <span className="block text-xs leading-relaxed text-a-text-2">{t('crm.wizard.upload_hint')}</span>
            {limits && (
              <span className="block text-xs leading-relaxed text-a-text-2">
                {t('crm.wizard.upload_limits', { count: limits.count, formats, each: megabytes(limits.each_bytes), total: megabytes(limits.total_bytes) })}
              </span>
            )}
          </label>
        </div>
        {value.files.length > 0 && (
          <ul className="space-y-1.5">
            {value.files.map(file => (
              <li key={fileKey(file)} className="flex items-center gap-2 rounded-lg border border-a-border px-2.5 py-1">
                <FileText size={15} className="shrink-0 text-a-text-2" aria-hidden />
                <span className="min-w-0 flex-1 truncate text-sm text-a-text" title={file.name}>{file.name}</span>
                <IconButton icon={X} size="sm" label={t('crm.wizard.remove_file', { name: file.name })} disabled={disabled} onClick={() => {
                  setProblem('')
                  update({ files: value.files.filter(item => item !== file) })
                }} />
              </li>
            ))}
          </ul>
        )}
        {fileError && <p role="alert" className="text-sm text-a-danger">{fileError}</p>}
      </div>

      {knowledge && (
        <label className={`${BOX} flex items-start gap-2.5 text-sm ${hasKnowledge && !disabled ? 'cursor-pointer' : ''}`}>
          <span aria-hidden className={`${CHIP} crm-ai-soft`}><BookOpen size={15} /></span>
          <span className="min-w-0 flex-1 space-y-0.5">
            <span className="block font-semibold text-a-text">{t('crm.wizard.use_knowledge')}</span>
            <span className="block text-xs text-a-text-2">{t('crm.wizard.knowledge_count', knowledge)}</span>
          </span>
          <input type="checkbox" checked={Boolean(value.knowledge && hasKnowledge)} disabled={disabled || !hasKnowledge}
            onChange={event => update({ knowledge: event.target.checked })} className="mt-1.5 h-4 w-4 shrink-0 accent-a-accent" />
        </label>
      )}

      <div className={`${BOX} space-y-2`}>
        <label className={`flex items-center gap-2.5 text-sm font-semibold text-a-text ${disabled ? '' : 'cursor-pointer'}`}>
          <span aria-hidden className={`${CHIP} bg-a-st-pending/12 text-a-st-pending`}><Search size={15} /></span>
          <span className="min-w-0 flex-1">{t('crm.wizard.search_web')}</span>
          <input type="checkbox" checked={value.search} onChange={event => update({ search: event.target.checked })}
            className="h-4 w-4 shrink-0 accent-a-accent" disabled={disabled} />
        </label>
        {value.search && (
          <label className="block space-y-1 text-xs font-medium text-a-text-2">
            <span>{t('crm.sales.profile.fields.name')}</span>
            <input className={SALES_FIELD} value={value.name} onChange={event => update({ name: event.target.value })}
              placeholder={t('crm.wizard.name_prompt')} maxLength={200} disabled={disabled} />
          </label>
        )}
      </div>

      {!!capture?.pages?.length && <details className="rounded-xl border border-a-border p-3">
        <summary className="cursor-pointer text-sm font-medium text-a-text">{t('crm.wizard.pages_read', { total: capture.pages.length })}</summary>
        <div className="mt-2"><EvidenceList sources={capture.pages.map(page => ({ ...page, type: 'website' }))} /></div>
      </details>}
      {error && <div role="alert"><Notice tone="warning">{error}</Notice></div>}
    </div>
  )
}
