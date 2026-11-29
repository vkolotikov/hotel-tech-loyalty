import { Check } from 'lucide-react'

/**
 * The mark a task is finished with (owner 2026-11-29: "easier or larger option to mark done … finished tasks as a
 * stimulus"): an open ring that shows a tick as soon as it is pointed at or focused, and — once the task is done — a
 * filled green badge with its tick. `fresh` pops the badge for the task that was finished a moment ago. A picture only:
 * the button around it carries the name and the press.
 */
export function DoneMark({ done, small = false, fresh = false }: { done: boolean; small?: boolean; fresh?: boolean }) {
  const box = small ? 'h-4 w-4' : 'h-5 w-5'
  return done
    ? <span aria-hidden data-done-mark="" className={`time-done-badge grid shrink-0 place-items-center rounded-full ${box} ${fresh ? 'time-pop' : ''}`}><Check size={small ? 11 : 13} strokeWidth={3.5} /></span>
    : <span aria-hidden className={`time-tick-ring grid shrink-0 place-items-center rounded-full ${box}`}><Check size={small ? 10 : 12} strokeWidth={3.5} /></span>
}
