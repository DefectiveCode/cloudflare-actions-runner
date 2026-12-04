export const updatingRetryMs = 2000;
export const updatingAttempts = 30;
const queryAttempts = 3;

export const isUpdating = (error: unknown) => error instanceof Error && error.message.includes('does not implement the method');

export const retryWhileUpdating = (failures: number, error: unknown) =>
    typeof document !== 'undefined' && isUpdating(error) && failures < queryAttempts;
