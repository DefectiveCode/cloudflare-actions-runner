import { duration } from './format';

export type Estimate = Readonly<{ expectedSeconds: number | null; samples: number }>;

export const minimumSamples = 3;
export const sampleWindow = 20;
export const runningCap = 95;
export const lifetimeWarning = 0.8;

export type Progress =
    | { kind: 'learning'; samples: number }
    | { kind: 'running'; percent: number; elapsed: number; expected: number }
    | { kind: 'over'; elapsed: number; expected: number };

export function progressOf(elapsed: number, { expectedSeconds, samples }: Estimate): Progress {
    if (expectedSeconds === null) return { kind: 'learning', samples };
    if (elapsed >= expectedSeconds) return { kind: 'over', elapsed, expected: expectedSeconds };
    return { kind: 'running', percent: Math.min(runningCap, (elapsed / expectedSeconds) * 100), elapsed, expected: expectedSeconds };
}

export function combinedProgress(children: readonly { elapsed: number; estimate: Estimate }[]): Progress {
    const known = children.filter(({ estimate }) => estimate.expectedSeconds !== null);
    if (!known.length) return { kind: 'learning', samples: Math.max(0, ...children.map(({ estimate }) => estimate.samples)) };
    const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0);
    return progressOf(total(known.map(({ elapsed }) => elapsed)), {
        expectedSeconds: total(known.map(({ estimate }) => estimate.expectedSeconds!)),
        samples: minimumSamples,
    });
}

export function progressText(progress: Progress) {
    if (progress.kind === 'learning') {
        return `Learning how long this job takes — progress appears after ${minimumSamples} successful runs (${progress.samples} so far).`;
    }
    if (progress.kind === 'over') return `${duration(progress.elapsed - progress.expected)} over usual`;
    return `~${duration(Math.max(0, progress.expected - progress.elapsed))} left (usual ${duration(progress.expected)})`;
}
