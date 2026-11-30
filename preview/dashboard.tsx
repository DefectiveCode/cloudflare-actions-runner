import { Dialog } from 'radix-ui';
import { useState, type FormEvent, type ReactElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { estimateCompute, jobs, snapshotAt, type Job } from './proof';

const timestamp = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
});
const shortDate = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const utc = (value: string) => `${timestamp.format(new Date(value))} UTC`;
const secondsBetween = (start: string, end: string) => Math.round((Date.parse(end) - Date.parse(start)) / 1000);
const started = (job: Job): job is Job & { startedAt: string; runnerId: number } => job.runnerId !== null && job.startedAt !== null;
const runtime = (job: Job) => (started(job) ? secondsBetween(job.startedAt, job.completedAt ?? snapshotAt) : null);
const wait = (job: Job) => secondsBetween(job.createdAt, (started(job) ? job.startedAt : job.completedAt) ?? snapshotAt);
const duration = (seconds: number) => (seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`);
const quantity = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;
const mean = (seconds: number[]) =>
    seconds.length ? duration(Math.round(seconds.reduce((total, value) => total + value, 0) / seconds.length)) : '—';
const outcomes: Record<string, string> = { success: 'Succeeded', cancelled: 'Canceled', failure: 'Failed', in_progress: 'Running', queued: 'Queued' };
const outcome = ({ conclusion, status }: { conclusion: string | null; status: string }) =>
    outcomes[conclusion ?? status] ?? (conclusion ?? status).replaceAll('_', ' ');
const cost = (seconds: number | null) => {
    if (seconds === null) return 'Unavailable';
    const { low, high } = estimateCompute(seconds);
    return `$${low.toFixed(6)}–$${high.toFixed(6)}`;
};

const iconPaths = {
    limits: 'M4 7h8m4 0h4M4 17h3m4 0h9 M16 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm-5 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
    clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
    timer: 'M20 14a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM10 2h4m-2 0v4m0 8 3-3m3-4 2-2',
    layers: 'm12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5m-18 4 9 5 9-5',
    close: 'm6 6 12 12M6 18 18 6',
    arrow: 'M6 18 18 6M7 6h11v11',
    chevron: 'm9 5 7 7-7 7',
    server: 'M4 4h16v6H4zM4 14h16v6H4zM7 7h.01M7 17h.01',
};
function Icon({ name, className = 'size-4' }: { name: keyof typeof iconPaths; className?: string }) {
    return (
        <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`shrink-0 ${className}`}
        >
            <path d={iconPaths[name]} />
        </svg>
    );
}

function Badge({ job }: { job: Job }) {
    const success = job.conclusion === 'success';
    return (
        <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${success ? 'bg-success-bg text-success' : 'bg-canvas text-muted'}`}
        >
            <span className="size-1.5 rounded-full bg-current" />
            {outcome(job)}
        </span>
    );
}

function Modal({ title, description, eyebrow, children }: { title: string; description: string; eyebrow: string; children: ReactNode }) {
    return (
        <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-40 bg-night/65" />
            <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[min(36rem,calc(100%-2rem))] -translate-1/2 overflow-y-auto overscroll-contain rounded-2xl border border-line bg-white p-5 shadow-2xl sm:p-7">
                <header className="pr-10">
                    <p className="kicker">{eyebrow}</p>
                    <Dialog.Title className="mt-2 text-2xl leading-tight font-semibold tracking-tight">{title}</Dialog.Title>
                    <Dialog.Description className="mt-1.5 text-sm text-muted">{description}</Dialog.Description>
                </header>
                <Dialog.Close
                    type="button"
                    aria-label="Close dialog"
                    className="absolute top-3 right-3 grid size-11 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink"
                >
                    <Icon name="close" />
                </Dialog.Close>
                {children}
            </Dialog.Content>
        </Dialog.Portal>
    );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="min-w-0">
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="mt-1 text-sm font-medium wrap-anywhere">{children}</dd>
        </div>
    );
}

function JobDialog({ job, trigger }: { job: Job; trigger: ReactElement }) {
    const run = runtime(job);
    const start = started(job) ? job.startedAt : null;
    return (
        <Dialog.Root>
            <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
            <Modal title={job.name} eyebrow={`Job details / Attempt ${job.attempt}`} description={`GitHub job #${job.id}`}>
                <div className="mt-4">
                    <Badge job={job} />
                </div>
                <dl className="my-5 grid grid-cols-2 gap-x-5 gap-y-4">
                    <Fact label="Repository">{job.repository}</Fact>
                    <Fact label="Branch">{job.branch}</Fact>
                    <Fact label="Workflow run">#{job.runId}</Fact>
                    <Fact label="Runner profile">{job.profile}</Fact>
                    <Fact label="Assigned runner">{job.runnerName ?? 'Unassigned'}</Fact>
                    {job.runnerId !== null && <Fact label="Runner ID">{job.runnerId}</Fact>}
                </dl>
                <section className="border-t border-line py-4">
                    <h3 className="font-semibold">Timeline</h3>
                    <dl className="mt-3 space-y-2 text-sm">
                        {[
                            ['Queued', utc(job.createdAt)],
                            ['Started', start ? utc(start) : 'Not started'],
                            [job.conclusion === 'cancelled' ? 'Canceled' : 'Finished', job.completedAt ? utc(job.completedAt) : 'Not finished'],
                        ].map(([label, value]) => (
                            <div key={label} className="flex flex-wrap justify-between gap-x-3">
                                <dt className="text-muted">{label}</dt>
                                <dd className="font-mono text-xs leading-5">{value}</dd>
                            </div>
                        ))}
                    </dl>
                </section>
                <div className="rounded-lg border border-line bg-canvas p-4">
                    <dl className="grid grid-cols-2 gap-4">
                        <Fact label={start ? 'Queue to start' : job.conclusion === 'cancelled' ? 'In queue before cancellation' : 'Time in queue'}>
                            {duration(wait(job))}
                        </Fact>
                        <Fact label="Execution time">{run === null ? 'Not started' : duration(run)}</Fact>
                        <Fact label="Execution-window cost">{cost(run)}</Fact>
                        <Fact label="Full-run estimate">Unavailable</Fact>
                    </dl>
                    <p className="mt-3 text-xs leading-relaxed text-muted">
                        {run === null ? 'No assigned execution window was recorded.' : 'The range models container list prices for execution only.'}{' '}
                        Container launch-to-stop time was not recorded.
                    </p>
                </div>
                <section className="my-5">
                    <h3 className="font-semibold">Workflow steps</h3>
                    {job.steps.length ? (
                        <ol className="mt-2 divide-y divide-line">
                            {job.steps.map((step, index) => (
                                <li key={`${index}-${step.name}`} className="flex items-baseline justify-between gap-3 py-2.5 text-sm">
                                    <span className="min-w-0 wrap-anywhere">{step.name}</span>
                                    <span className="shrink-0 text-xs text-muted">
                                        {outcome(step)}
                                        {step.startedAt && step.completedAt && ` · ${duration(secondsBetween(step.startedAt, step.completedAt))}`}
                                    </span>
                                </li>
                            ))}
                        </ol>
                    ) : (
                        <p className="mt-2 text-sm text-muted">{start ? 'No steps recorded.' : 'No workflow steps ran.'}</p>
                    )}
                </section>
                <a
                    href={job.htmlUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-graphite px-4 text-sm font-semibold text-white hover:bg-ink"
                >
                    View job on GitHub <Icon name="arrow" />
                </a>
            </Modal>
        </Dialog.Root>
    );
}

const limitFields = [
    { name: 'concurrent', label: 'Concurrent runners', max: 8, hint: 'Runner slots available at the same time.' },
    { name: 'unclaimed', label: 'Unclaimed timeout (minutes)', max: 120, hint: 'Time allowed for a launched runner to pick up a job.' },
    { name: 'lifetime', label: 'Maximum lifetime (minutes)', max: 120, hint: 'Total time from launch, including startup and execution.' },
] as const;
type Limits = Record<(typeof limitFields)[number]['name'], number>;
const defaults: Limits = { concurrent: 2, unclaimed: 5, lifetime: 60 };
const limitsKey = 'cloudflare-actions-runner:preview:limits';
function readLimits(): Limits {
    const stored = new URLSearchParams(localStorage.getItem(limitsKey) ?? '');
    const values = {
        concurrent: Number(stored.get('concurrent')),
        unclaimed: Number(stored.get('unclaimed')),
        lifetime: Number(stored.get('lifetime')),
    };
    return limitFields.every(({ name, max }) => Number.isInteger(values[name]) && values[name] >= 1 && values[name] <= max) &&
        values.unclaimed <= values.lifetime
        ? values
        : defaults;
}

function LimitsDialog({ limits, onSave }: { limits: Limits; onSave: (limits: Limits) => void }) {
    const [open, setOpen] = useState(false);
    function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        const values = {
            concurrent: Number(data.get('concurrent')),
            unclaimed: Number(data.get('unclaimed')),
            lifetime: Number(data.get('lifetime')),
        };
        if (values.unclaimed > values.lifetime) {
            const input = form.elements.namedItem('unclaimed') as HTMLInputElement;
            input.setCustomValidity('Unclaimed timeout must not exceed maximum lifetime.');
            input.reportValidity();
            return;
        }
        localStorage.setItem(limitsKey, new URLSearchParams([...data].map(([key, value]) => [key, String(value)])).toString());
        onSave(values);
        setOpen(false);
    }
    return (
        <Dialog.Root open={open} onOpenChange={setOpen}>
            <Dialog.Trigger
                type="button"
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/25 bg-graphite px-3.5 text-sm font-semibold text-white hover:bg-white/15"
            >
                <Icon name="limits" />
                Runner limits
            </Dialog.Trigger>
            <Modal
                title="Runner limits"
                eyebrow="Configuration"
                description="Saved in this browser only. These values do not change the policy enforced by an installation."
            >
                <form
                    onSubmit={save}
                    onInput={(event) => (event.currentTarget.elements.namedItem('unclaimed') as HTMLInputElement).setCustomValidity('')}
                    className="mt-5 space-y-5"
                >
                    {limitFields.map(({ name, label, max, hint }) => (
                        <div key={name}>
                            <label htmlFor={`limit-${name}`} className="block text-sm font-semibold">
                                {label}
                            </label>
                            <input
                                id={`limit-${name}`}
                                name={name}
                                type="number"
                                min={1}
                                max={max}
                                step={1}
                                inputMode="numeric"
                                defaultValue={limits[name]}
                                required
                                aria-describedby={`hint-${name}`}
                                className="mt-1.5 h-11 w-full rounded-lg border border-line bg-white px-3 font-mono text-sm"
                            />
                            <p id={`hint-${name}`} className="mt-1.5 text-xs text-muted">
                                {hint} Range: 1–{max}.
                            </p>
                        </div>
                    ))}
                    <div className="flex justify-end gap-2 border-t border-line pt-4">
                        <Dialog.Close type="button" className="min-h-11 rounded-lg px-4 text-sm font-medium hover:bg-canvas">
                            Cancel
                        </Dialog.Close>
                        <button type="submit" className="min-h-11 rounded-lg bg-graphite px-4 text-sm font-semibold text-white hover:bg-ink">
                            Save limits
                        </button>
                    </div>
                </form>
            </Modal>
        </Dialog.Root>
    );
}

function Metric({ label, value, note, icon }: { label: string; value: string; note: string; icon: keyof typeof iconPaths }) {
    return (
        <article className="panel flex flex-col justify-between p-4 lg:p-5">
            <div className="flex items-center justify-between gap-2 text-muted">
                <h3 className="text-sm font-medium">{label}</h3>
                <Icon name={icon} className="size-4 md:max-lg:hidden" />
            </div>
            <p className="my-2.5 text-3xl leading-none font-semibold tracking-[-0.055em] whitespace-nowrap tabular-nums lg:text-4xl">{value}</p>
            <p className="text-xs leading-relaxed text-muted">{note}</p>
        </article>
    );
}

function Metrics({ records }: { records: readonly Job[] }) {
    const assigned = records.filter(started);
    const durations = assigned.map((job) => runtime(job)!);
    const total = durations.reduce((sum, value) => sum + value, 0);
    const outcomes = [...new Set(records.map(outcome))]
        .map((label) => `${records.filter((job) => outcome(job) === label).length} ${label.toLowerCase()}`)
        .join(' · ');
    return (
        <section aria-label="Activity summary" className="grid grid-cols-2 gap-3 md:grid-cols-[1fr_1fr_1fr_1.7fr]">
            <Metric label="Job attempts" value={String(records.length)} note={outcomes || 'No recorded attempts'} icon="layers" />
            <Metric
                label="Queue to start"
                value={mean(assigned.map(wait))}
                note={`Average across ${quantity(assigned.length, 'assigned job')}`}
                icon="clock"
            />
            <Metric
                label="Execution time"
                value={mean(durations)}
                note={`Average across ${quantity(assigned.length, 'assigned job')}`}
                icon="timer"
            />
            <article className="rounded-[0.875rem] bg-graphite p-4 text-white sm:p-5">
                <h3 className="flex items-center gap-2 text-sm font-medium text-white/85">
                    <span className="size-2 rounded-sm bg-brand" />
                    Execution-window cost
                </h3>
                <p className="my-2 font-mono text-[clamp(.8rem,2.1vw,1.5rem)] leading-snug font-semibold tracking-[-0.07em] wrap-anywhere tabular-nums">
                    {cost(durations.length ? total : null)}
                </p>
                <p className="text-xs leading-relaxed text-white/75">
                    {durations.length ? `Modeled list price for ${duration(total)} of execution.` : 'No assigned execution window.'}
                </p>
            </article>
        </section>
    );
}

function AttemptChart({ records }: { records: readonly Job[] }) {
    const [readout, setReadout] = useState<HTMLDivElement | null>(null);
    const [trigger, setTrigger] = useState<'click' | 'hover'>('hover');
    const points = records.map((job) => ({ job, label: `Attempt ${job.attempt}`, wait: wait(job), execution: runtime(job) }));
    return (
        <section aria-labelledby="chart-title" className="panel min-w-0 p-4 sm:p-5">
            <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
                <div>
                    <p className="kicker">Performance</p>
                    <h2 id="chart-title" className="section-title mt-1">
                        Time by attempt
                    </h2>
                </div>
                <div className="flex flex-wrap gap-3 text-xs text-muted">
                    <span className="inline-flex items-center gap-1.5">
                        <i className="size-2 rounded-sm bg-wait" />
                        In queue
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                        <i className="size-2 rounded-sm bg-brand" />
                        Executing
                    </span>
                </div>
            </div>
            {points.length ? (
                <>
                    <div
                        className="mt-3 h-32 min-w-0 cursor-pointer"
                        onPointerOverCapture={(event) => setTrigger(event.pointerType === 'mouse' ? 'hover' : 'click')}
                        onPointerDownCapture={(event) => setTrigger(event.pointerType === 'mouse' ? 'hover' : 'click')}
                        onKeyDownCapture={() => setTrigger('hover')}
                    >
                        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: 128 }}>
                            <BarChart
                                data={points}
                                layout="vertical"
                                title="Time by attempt. Tap a bar or focus the chart and use the left and right arrow keys for values."
                                accessibilityLayer
                                margin={{ top: 2, right: 12, bottom: 0, left: 0 }}
                                barSize={18}
                            >
                                <CartesianGrid horizontal={false} stroke="var(--color-line)" strokeDasharray="3 4" />
                                <XAxis
                                    type="number"
                                    height={25}
                                    tickFormatter={(value: number) => `${value}s`}
                                    tickCount={5}
                                    tick={{ fill: 'var(--color-muted)', fontSize: 11 }}
                                    axisLine={false}
                                    tickLine={false}
                                />
                                <YAxis
                                    type="category"
                                    dataKey="label"
                                    width={84}
                                    tick={{ fill: 'var(--color-ink)', fontSize: 12 }}
                                    axisLine={false}
                                    tickLine={false}
                                />
                                <Bar dataKey="wait" name="In queue" stackId="time" fill="var(--color-wait)" isAnimationActive={false} />
                                <Bar dataKey="execution" name="Executing" stackId="time" fill="var(--color-brand)" isAnimationActive={false} />
                                {readout && (
                                    <Tooltip
                                        active
                                        portal={readout}
                                        wrapperStyle={{ visibility: 'visible' }}
                                        trigger={trigger}
                                        defaultIndex={points.length - 1}
                                        cursor={{ fill: 'var(--color-wait)', opacity: 0.08 }}
                                        isAnimationActive={false}
                                        content={({ activeIndex }) => {
                                            const point = points[Number(activeIndex ?? points.length - 1)];
                                            if (!point) return null;
                                            return (
                                                <div role="status" className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs">
                                                    <strong className="text-ink">
                                                        {shortDate.format(new Date(point.job.createdAt))} · {point.label}
                                                    </strong>
                                                    <span className="text-muted">
                                                        {duration(point.wait)}{' '}
                                                        {point.execution !== null
                                                            ? `in queue · ${duration(point.execution)} executing`
                                                            : point.job.conclusion === 'cancelled'
                                                              ? 'in queue before cancellation · never started'
                                                              : 'in queue · not started'}
                                                    </span>
                                                </div>
                                            );
                                        }}
                                    />
                                )}
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                    <div ref={setReadout} className="mt-2 min-h-10 rounded-lg bg-canvas px-3 py-2.5" />
                </>
            ) : (
                <p className="py-9 text-sm text-muted">No attempts in this period.</p>
            )}
        </section>
    );
}

function Fleet({ limits }: { limits: Limits }) {
    const active = jobs.filter((job) => job.status !== 'completed');
    const running = active.filter((job) => job.status === 'in_progress').length;
    return (
        <section aria-labelledby="fleet-title" className="panel flex min-w-0 flex-col p-4 sm:p-5">
            <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
                <div>
                    <p className="kicker">Capacity</p>
                    <h2 id="fleet-title" className="section-title mt-1">
                        Runner activity
                    </h2>
                </div>
                <span className="mb-1 shrink-0 rounded-md border border-line px-2 py-1 font-mono text-xs text-muted">
                    {running} running · {active.length - running} queued
                </span>
            </div>
            {active.length ? (
                <ul className="my-4 divide-y divide-line">
                    {active.map((job) => (
                        <li key={job.id}>
                            <JobDialog
                                job={job}
                                trigger={
                                    <button className="flex min-h-12 w-full items-center justify-between gap-3 rounded-md px-2 text-left text-sm font-semibold hover:bg-canvas">
                                        {job.name} · Attempt {job.attempt}
                                        <Badge job={job} />
                                    </button>
                                }
                            />
                        </li>
                    ))}
                </ul>
            ) : (
                <div className="my-4 flex flex-1 items-center gap-3 rounded-lg border border-dashed border-line px-4 py-5">
                    <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-canvas text-muted">
                        <Icon name="server" className="size-5" />
                    </div>
                    <div>
                        <p className="text-sm font-semibold">No active or queued jobs</p>
                        <p className="mt-1 text-xs text-muted">Completed attempts appear in recent jobs.</p>
                    </div>
                </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                <span>Local concurrency limit</span>
                <strong className="font-mono font-medium text-ink">{quantity(limits.concurrent, 'runner')}</strong>
            </div>
        </section>
    );
}

function History({ records }: { records: readonly Job[] }) {
    const [filter, setFilter] = useState('all');
    const history = records
        .filter((job) => job.status === 'completed')
        .slice()
        .reverse();
    const results = [...new Set(jobs.filter((job) => job.status === 'completed').map(outcome))];
    const visible = history.filter((job) => filter === 'all' || outcome(job) === filter);
    return (
        <section aria-labelledby="history-title" className="panel overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
                <div>
                    <p className="kicker">History</p>
                    <h2 id="history-title" className="section-title mt-1">
                        Recent jobs
                    </h2>
                </div>
                <label className="flex items-center gap-2 text-xs font-medium text-muted">
                    Outcome
                    <select
                        value={filter}
                        onChange={(event) => setFilter(event.target.value)}
                        className="min-h-10 rounded-lg border border-line bg-white px-2.5 text-sm text-ink"
                    >
                        <option value="all">All outcomes</option>
                        {results.map((result) => (
                            <option key={result}>{result}</option>
                        ))}
                    </select>
                </label>
            </div>
            {visible.length ? (
                <div className="overflow-x-auto" role="region" aria-label="Completed attempts" tabIndex={0}>
                    <table className="w-full min-w-[43rem] border-collapse text-left text-sm">
                        <thead className="border-y border-line bg-canvas text-xs font-medium text-muted">
                            <tr>
                                {['Job / attempt', 'Outcome', 'Queue to start', 'Execution', 'Execution-window cost', 'GitHub'].map((label) => (
                                    <th key={label} scope="col" className="px-3 py-2.5 font-medium first:ps-5 last:pe-5">
                                        {label}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                            {visible.map((job) => (
                                <tr key={job.id} className="hover:bg-canvas/60">
                                    <td className="py-1 ps-5 pe-3">
                                        <JobDialog
                                            job={job}
                                            trigger={
                                                <button
                                                    type="button"
                                                    className="group flex min-h-14 flex-col items-start justify-center rounded text-left"
                                                >
                                                    <span className="inline-flex items-center gap-1.5 font-semibold group-hover:underline">
                                                        {job.name}
                                                        <Icon name="chevron" className="size-3 text-muted" />
                                                    </span>
                                                    <span className="mt-0.5 font-mono text-[0.7rem] text-muted">
                                                        Attempt {job.attempt} · {shortDate.format(new Date(job.createdAt))}
                                                    </span>
                                                </button>
                                            }
                                        />
                                    </td>
                                    <td className="px-3">
                                        <Badge job={job} />
                                    </td>
                                    <td className="px-3 tabular-nums">{started(job) ? duration(wait(job)) : 'Not started'}</td>
                                    <td className="px-3 tabular-nums">{runtime(job) === null ? 'Not started' : duration(runtime(job)!)}</td>
                                    <td className="px-3 font-mono text-xs whitespace-nowrap">{cost(runtime(job))}</td>
                                    <td className="ps-3 pe-5">
                                        <a
                                            href={job.htmlUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            aria-label={`View attempt ${job.attempt}${started(job) ? ' logs' : ''} on GitHub`}
                                            className="inline-flex min-h-11 items-center gap-1 rounded text-xs font-medium text-muted hover:text-ink hover:underline"
                                        >
                                            {started(job) ? 'Logs' : 'Job'}
                                            <Icon name="arrow" className="size-3.5" />
                                        </a>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : (
                <p className="border-t border-line px-5 py-8 text-sm text-muted">No completed jobs match this selection.</p>
            )}
            <div className="border-t border-line px-5 py-3 text-xs leading-relaxed text-muted">
                <strong className="font-semibold text-ink">Full-run estimate: Unavailable.</strong> No complete launch-to-stop interval was recorded.
                Execution-window estimates exclude startup and shutdown and are not invoice totals.
            </div>
        </section>
    );
}

function Dashboard() {
    const [limits, setLimits] = useState(readLimits);
    const [days, setDays] = useState(7);
    const today = Date.parse(`${snapshotAt.slice(0, 10)}T00:00:00Z`);
    const from = today - (days - 1) * 86_400_000;
    const records = jobs.filter((job) => Date.parse(job.createdAt) >= from && Date.parse(job.createdAt) <= Date.parse(snapshotAt));
    return (
        <>
            <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:rounded focus:bg-white focus:p-3">
                Skip to dashboard
            </a>
            <header className="border-b border-white/10 bg-night text-white">
                <div className="frame flex min-h-16 items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                        <svg className="size-8 shrink-0" aria-hidden="true" viewBox="0 0 32 32">
                            <rect width="32" height="32" rx="7" fill="var(--color-brand)" />
                            <path d="m6 8 8 8-8 8h6l8-8-8-8zm10 0 8 8-8 8h5l8-8-8-8z" fill="var(--color-night)" />
                        </svg>
                        <span className="font-semibold tracking-tight">Runner Console</span>
                        <span className="ml-2 hidden border-l border-white/25 pl-4 text-sm text-white/70 sm:inline">Cloudflare Actions Runner</span>
                    </div>
                    <LimitsDialog limits={limits} onSave={setLimits} />
                </div>
            </header>
            <main id="main" className="frame space-y-4 pt-6 pb-7 sm:space-y-5 sm:pt-8">
                <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-4 pb-1">
                    <div>
                        <p className="kicker flex items-center gap-2">
                            <span aria-hidden="true" className="h-2 w-4 -skew-x-[25deg] border-x-4 border-brand" />
                            GitHub Actions{' '}
                            <span aria-hidden="true" className="text-muted/60">
                                /
                            </span>{' '}
                            Operations
                        </p>
                        <h1 className="mt-2 text-[clamp(2.45rem,4.5vw,3.6rem)] leading-[1.05] font-semibold tracking-[-0.065em]">Runner overview</h1>
                        <p className="mt-2 text-sm text-muted">Job activity and compute for your self-hosted runners.</p>
                    </div>
                    <div className="flex flex-col gap-2 sm:items-end">
                        <time dateTime={snapshotAt} className="text-xs text-muted">
                            As of {utc(snapshotAt)}
                        </time>
                        <div
                            role="group"
                            aria-label="UTC date range"
                            className="inline-flex self-start rounded-lg border border-line bg-white p-0.5 sm:self-end"
                        >
                            {[1, 7, 30].map((period) => (
                                <button
                                    key={period}
                                    type="button"
                                    aria-pressed={days === period}
                                    onClick={() => setDays(period)}
                                    className="min-h-9 rounded-md px-3 text-xs font-semibold text-muted hover:bg-canvas aria-pressed:bg-graphite aria-pressed:text-white"
                                >
                                    {period === 1 ? 'Today' : `${period} days`}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
                <Metrics records={records} />
                <div className="grid gap-4 sm:gap-5 md:grid-cols-[1.55fr_1fr]">
                    <AttemptChart records={records} />
                    <Fleet limits={limits} />
                </div>
                <History records={records} />
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-muted">
                    <span>
                        Reporting period: {shortDate.format(from)} – {shortDate.format(new Date(snapshotAt))} UTC
                    </span>
                    <span>Source: GitHub Actions</span>
                </div>
            </main>
            <footer className="mt-auto bg-night text-white">
                <div className="frame flex min-h-20 flex-wrap items-center justify-between gap-x-5 gap-y-2 py-4">
                    <p className="text-sm text-white/80">A product built by Defective Code</p>
                    <a href="https://defectivecode.com/" aria-label="Defective Code website" className="inline-flex min-h-11 items-center rounded">
                        <picture>
                            <source media="(prefers-reduced-motion: reduce)" srcSet="./defective-code-still.png" />
                            <img src="./defective-code.webp" width="145" height="33" alt="Defective Code" />
                        </picture>
                    </a>
                </div>
            </footer>
        </>
    );
}

createRoot(document.getElementById('root')!).render(<Dashboard />);
