// What the server said went wrong ({ error }, its answer to a refused request), or a fallback for no answer at all.
export function problemOf(error: unknown, fallback: string): string {
  const data = (error as { data?: { error?: unknown } } | undefined)?.data;
  return typeof data?.error === "string" ? data.error : fallback;
}

// Whether a refused request means what was asked for isn't there: not found (404), or an address that can't be one
// (400: an id that isn't an id). Anything else (no answer, the server failing) is worth trying again.
export function isGone(error: unknown): boolean {
  const status = (error as { status?: unknown } | undefined)?.status;
  return status === 404 || status === 400;
}
