export const runnerLogLimit = 16 * 1024;

export type RunnerOutput = Readonly<{ log: string | null; exit: string | null }>;

export const cleanRunnerLog = (log: string) =>
    log
        .slice(-runnerLogLimit)
        .replace(/\x1b\[[\d;?]*[a-zA-Z]/g, '')
        .replace(/\r\n?/g, '\n')
        .replace(/[^\P{Cc}\n\t]/gu, '');

export const exitText = (error: Error & { exitCode?: number }) => {
    if (error.exitCode === undefined) return error.message;
    const deprecated = error.exitCode === 7 ? ': GitHub no longer accepts this runner version' : '';
    return `The container exited with code ${error.exitCode}${deprecated}.`;
};
