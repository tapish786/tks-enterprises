export interface ContactSubmissionLock {
  current: boolean;
}

/** Synchronous lock prevents two submit events before React rerenders. */
export function tryAcquireContactSubmission(lock: ContactSubmissionLock): boolean {
  if (lock.current) return false;
  lock.current = true;
  return true;
}

export function releaseContactSubmission(lock: ContactSubmissionLock): void {
  lock.current = false;
}
