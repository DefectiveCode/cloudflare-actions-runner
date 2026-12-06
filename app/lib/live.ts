import { useLeaveSession } from './leave-session';
import { livePolicy } from './live/policy';
import { useLiveSocket } from './live/use-live-socket';
import { livePath } from './session';

export function useLiveUpdates(): void {
    useLiveSocket({ path: livePath, policy: livePolicy, onSignedOut: useLeaveSession() });
}

export { useNow } from './now';
