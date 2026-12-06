/** The sentence the server answered a failed request with (`{ message }`), when it gave one. */
export function serverMessage(error: unknown): string | undefined {
  const message = (error as { response?: { data?: { message?: unknown } } } | null)?.response?.data?.message
  return typeof message === 'string' && message.trim() !== '' ? message : undefined
}
