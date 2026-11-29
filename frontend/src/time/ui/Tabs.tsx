/**
 * A choice between a few views or filters as one segmented control (2026-11-29, the owner: "do not need rounded,
 * maybe more rectangle … apple clean"): a track with the chosen one filled (aria-pressed buttons); a count after a
 * label from 1. It scrolls sideways rather than wrap when a phone is too narrow for it.
 */
export function Tabs<T extends string>({ label, items, value, onChange }: {
  label: string
  items: { key: T; label: string; count?: number }[]
  value: T
  onChange: (next: T) => void
}) {
  return (
    <div role="group" aria-label={label} data-segmented="" className="inline-flex max-w-full gap-0.5 overflow-x-auto rounded-lg border border-a-border bg-a-surface p-0.5 [scrollbar-width:none]">
      {items.map(item => {
        const on = item.key === value
        return (
          <button key={item.key} type="button" aria-pressed={on} onClick={() => onChange(item.key)}
            className={`inline-flex min-h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-a-accent ${on ? 'bg-a-accent text-a-accent-ink' : 'text-a-text-2 hover:bg-a-surface-2 hover:text-a-text'}`}>
            {item.label}
            {item.count !== undefined && item.count > 0 && (
              <span className={`min-w-5 rounded-full px-1.5 text-center text-xs leading-5 ${on ? 'bg-a-accent-ink/20 text-a-accent-ink' : 'bg-a-surface-2 text-a-text'}`}>{item.count}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}
