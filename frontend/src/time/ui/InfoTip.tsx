import { createElement, useRef, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { Info } from 'lucide-react'
import { tipLeft } from './tipLogic'

const BUBBLE = 'pointer-events-none absolute top-full z-40 mt-1.5 hidden w-max max-w-[min(18rem,calc(100vw-2rem))] whitespace-normal rounded-lg border border-a-border bg-a-surface-2 px-2.5 py-1.5 text-left text-xs font-normal normal-case leading-snug tracking-normal text-a-text shadow-a-lg group-hover/tip:block group-focus-within/tip:block'

/** Keeps a bubble inside the page: measured when it is about to show (it is drawn by then: hover and focus are styles). */
function useFit(align: 'left' | 'right') {
  const box = useRef<HTMLElement>(null)
  const bubble = useRef<HTMLSpanElement>(null)
  const fit = () => {
    if (!box.current || !bubble.current) return
    const anchor = box.current.getBoundingClientRect()
    bubble.current.style.right = 'auto'
    bubble.current.style.left = `${tipLeft(anchor, bubble.current.offsetWidth, document.documentElement.clientWidth, align)}px`
  }
  return { box, bubble, fit }
}

/**
 * The words that used to sit under a title (owner 2026-11-29: "minimize copy … no need unnecessary descriptions … more
 * icons"): an (i) beside it. The sentence is the button's name for a screen reader and shows in a small bubble on hover,
 * on focus and at a tap. No script decides whether it shows; script only keeps it inside the page.
 */
export function InfoTip({ text, align = 'left' }: { text: string; align?: 'left' | 'right' }) {
  const { box, bubble, fit } = useFit(align)
  return (
    <span ref={box as RefObject<HTMLSpanElement | null>} onMouseEnter={fit} onFocus={fit} className="group/tip relative inline-flex shrink-0 align-middle">
      <button type="button" aria-label={text}
        className="grid h-5 w-5 place-items-center rounded-full text-a-text-2 transition-colors hover:text-a-text focus-visible:text-a-text focus-visible:outline-2 focus-visible:outline-a-accent">
        <Info size={13} aria-hidden />
      </button>
      <span ref={bubble} aria-hidden="true" className={`${BUBBLE} ${align === 'right' ? 'right-0' : 'left-0'}`}>{text}</span>
    </span>
  )
}

/**
 * Something that explains itself when pointed at, focused or tapped (a badge's medal, an AI tool): the same bubble as
 * the (i), under `children`. The words are read out once, hidden from the eye until asked for. `as` names the element
 * (a list's item stays a list item); other attributes go to it as given.
 */
export function Tipped({ as = 'span', text, align = 'left', className = '', children, ...rest }: {
  as?: 'span' | 'li' | 'div'
  text: string
  align?: 'left' | 'right'
  className?: string
  children: ReactNode
} & Record<`data-${string}`, string | undefined> & { style?: CSSProperties }) {
  const { box, bubble, fit } = useFit(align)
  return createElement(as, {
    ...rest, ref: box, tabIndex: 0, onMouseEnter: fit, onFocus: fit,
    className: `group/tip relative focus-visible:outline-2 focus-visible:outline-a-accent ${className}`,
  },
    children,
    <span key="words" className="sr-only">{text}</span>,
    <span key="bubble" ref={bubble} aria-hidden="true" className={`${BUBBLE} ${align === 'right' ? 'right-0' : 'left-0'}`}>{text}</span>,
  )
}
