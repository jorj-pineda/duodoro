// Requests someone is waiting on: signing in, and the focus total read before a
// room opens. Focus writes are left alone, because aborting one hides whether it
// saved. Aborting ends the request itself, so its admission slot is freed too.
const BOUNDED_PATHS = new Set(['/auth/v1/user', '/rest/v1/rpc/total_focus_seconds']);
function createBoundedFetch({ fetchImpl = globalThis.fetch, timeoutMs = 5000 } = {}) {
  return (input, options = {}) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (!BOUNDED_PATHS.has(url.pathname)) return fetchImpl(input, options);
    const caller = options.signal || input?.signal;
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = caller ? AbortSignal.any([caller, timeout]) : timeout;
    return fetchImpl(input, { ...options, signal });
  };
}
module.exports = { createBoundedFetch };
