import en from '../i18n/help.en.json'

/**
 * The English word behind a Help key (`time.help.<key>`): what a missing bundle falls back to. It is read from the
 * English bundle itself, so the guides' words live in one place per language and never in the code as a second copy.
 */
export function english(key: string): string {
  let node: unknown = en
  for (const part of key.split('.')) {
    node = node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined
  }
  return typeof node === 'string' ? node : key
}
