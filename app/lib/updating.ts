export const updatingRetryMs = 2000;
export const updatingWindowMs = 3 * 60 * 1000;
const quietMs = 30 * 1000;
const queryAttempts = 3;

const streak = { since: 0, seen: 0 };

export const isUpdating = (error: unknown) => error instanceof Error && error.message.includes('does not implement the method');

export const retryWhileUpdating = (failures: number, error: unknown) =>
    typeof document !== 'undefined' && isUpdating(error) && failures < queryAttempts;

export function withinUpdateWindow(now: number) {
    if (now - streak.seen > quietMs) streak.since = now;
    streak.seen = now;
    return now - streak.since < updatingWindowMs;
}
