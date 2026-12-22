/** Visible Home widgets reread this often; tab return and live events still read at once. */
export const WIDGET_REFRESH_MS = 120_000;

type Cadence = {
  /** Read interval while the channel is subscribed and quiet. */
  live: number;
  /** Read interval while the channel is not subscribed. */
  fallback: number;
  /** The fallback interval also applies this long after a change event. */
  afterChange?: number;
};

/**
 * Safety-net reads for a list that a Realtime channel keeps current. Pass
 * channel statuses to `status` and change events to `changed`; `start` runs
 * `read` on the cadence until its returned stop function is called. Each join
 * reads once, since events sent before it were missed.
 */
export function createReconcilePoll({ live, fallback, afterChange = 0 }: Cadence) {
  let subscribed = false;
  let changedUntil = -Infinity;
  let refresh: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dueAt = Infinity;
  const delay = () => subscribed && Date.now() >= changedUntil ? live : fallback;
  const schedule = () => {
    clearTimeout(timer);
    if (!refresh) return;
    const wait = delay();
    dueAt = Date.now() + wait;
    timer = setTimeout(() => { refresh?.(); schedule(); }, wait);
  };
  const hurry = () => { if (Date.now() + delay() < dueAt) schedule(); };
  return {
    status(status: string) {
      if ((status === "SUBSCRIBED") === subscribed) return;
      subscribed = !subscribed;
      if (subscribed) refresh?.();
      schedule();
    },
    changed() { changedUntil = Date.now() + afterChange; hurry(); },
    start(read: () => void) {
      refresh = read;
      schedule();
      return () => { refresh = null; clearTimeout(timer); };
    },
  };
}
