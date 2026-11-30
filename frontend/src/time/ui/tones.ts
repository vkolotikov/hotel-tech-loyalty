export type Tone = 'neutral' | 'accent' | 'pending' | 'progress' | 'success' | 'danger' | 'ai' | 'gold'

/** The icon's chip per tone: a 12 % tint of the tone with the tone as ink (the Atelier status tones, the AI's violet, recognition's gold). */
export const TONE_CHIP: Record<Tone, string> = {
  neutral: 'bg-a-surface-2 text-a-text-2',
  accent: 'bg-a-accent/12 text-a-accent-text',
  pending: 'bg-a-st-pending/12 text-a-st-pending',
  progress: 'bg-a-st-progress/12 text-a-st-progress',
  success: 'bg-a-st-confirmed/12 text-a-st-confirmed',
  danger: 'bg-a-danger/12 text-a-danger',
  ai: 'time-ai-soft',
  gold: 'time-gold-soft',
}

/** A tone as the colour of a small icon on the page's own surface (no chip). */
export const TONE_TEXT: Record<Tone, string> = {
  neutral: 'text-a-text-2',
  accent: 'text-a-accent-text',
  pending: 'text-a-st-pending',
  progress: 'text-a-st-progress',
  success: 'text-a-st-confirmed',
  danger: 'text-a-danger',
  ai: 'time-ai-text',
  gold: 'time-gold-text',
}
