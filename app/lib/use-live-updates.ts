import { useLeaveSession } from './leave-session';
import { useLiveSocket } from './live/use-live-socket';
import { livePolicy } from './live/policy';
import { livePath } from './session';

export function useLiveUpdates(): void {
    useLiveSocket({ path: livePath, policy: livePolicy, onSignedOut: useLeaveSession() });
}
