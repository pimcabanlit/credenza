// A chunk's failure in plain words, for seed_chunk.error and the pages. The raw error goes to the
// logs only, so no driver message or trace reaches a page.

/** Forge SQL's error shape (ForgeSQLAPIError): a code and the HTTP status. */
interface SqlErrorLike {
  code?: unknown;
  responseDetails?: { status?: unknown };
}

export function plainSeedError(error: unknown): string {
  const e = (error && typeof error === 'object' ? error : {}) as SqlErrorLike;
  if (e.code === 'QUERY_TIMED_OUT') return 'the database took too long to answer';
  if (e.responseDetails?.status === 429) return 'Forge SQL was busy and asked the app to slow down';
  if (e.code === 'SQL_EXECUTION_ERROR' || e.code === 'INVALID_SQL_QUERY' || e.code === 'SQL_POLICY_VIOLATION') {
    return 'the database refused a statement';
  }
  return 'something went wrong (the app logs have the details)';
}
