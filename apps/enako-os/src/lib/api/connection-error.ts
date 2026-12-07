export class ConnectionError extends Error {
  constructor(cause: unknown) {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const message = offline
      ? 'You’re offline. Check your internet connection and try again.'
      : 'ENAKO OS couldn’t connect. Check your internet connection and try again.';
    super(!offline && cause instanceof Error && cause.name === 'TimeoutError'
      ? 'The request timed out. Check your internet connection and verify whether any changes were saved before retrying.'
      : message, { cause });
  }
}
