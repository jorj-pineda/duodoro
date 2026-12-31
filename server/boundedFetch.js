// Requests someone is waiting on: signing in, and the focus total and friend list
// read before a room opens. The server only reads friendships. Focus writes are left alone, because aborting one hides whether it
// saved. Aborting ends the request itself, so its admission slot is freed too.
const BOUNDED_PATHS = new Set([
  '/auth/v1/user',
  '/rest/v1/rpc/total_focus_seconds',
  '/rest/v1/rpc/list_accepted_friend_ids',
  '/rest/v1/friendships',
]);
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
