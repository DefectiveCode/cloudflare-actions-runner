import { stripVTControlCharacters } from 'node:util';

export const runnerLogLimit = 16 * 1024;

export type RunnerOutput = Readonly<{ log: string | null; exit: string | null }>;

export const cleanRunnerLog = (log: string) =>
    stripVTControlCharacters(log)
        .replace(/\r\n?/g, '\n')
        .replace(/\uFFFD|[^\P{Cc}\n\t]/gu, '');

export const exitText = (error: Error & { exitCode?: number }) => {
    if (error.exitCode === undefined) return error.message;
    const deprecated = error.exitCode === 7 ? ': GitHub no longer accepts this runner version' : '';
    return `The container exited with code ${error.exitCode}${deprecated}.`;
};
