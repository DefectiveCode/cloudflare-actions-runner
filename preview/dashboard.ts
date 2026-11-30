/// <reference lib="dom" />

type Task = { name: string; repo: string; branch: string };
type Job = {
    id: number;
    task: Task;
    queued: number;
    runtime: number;
    started?: number;
    finished?: number;
    limit?: number;
    result?: 'Succeeded' | 'Failed' | 'Timed out';
};

const day = 86_400;
const hour = 3_600;
const tasks: Task[] = [
    { name: 'Integration tests', repo: 'ember-relay', branch: 'main' },
    { name: 'Build package', repo: 'paper-engine', branch: 'release/next' },
    { name: 'Preview build', repo: 'mosaic-ui', branch: 'feat/sidebar' },
    { name: 'Unit tests', repo: 'paper-engine', branch: 'main' },
    { name: 'Check types', repo: 'mosaic-ui', branch: 'main' },
    { name: 'Verify schema', repo: 'ember-relay', branch: 'feat/indexes' },
];
const limits = { runners: 2, minutes: 60 };
let clock = Date.UTC(2026, 10, 18, 16, 40) / 1000;
let period = 7;
let page = 0;
const pageSize = 5;
const midnight = (time: number) => Math.floor(time / day) * day;
const date = (time: number, options: Intl.DateTimeFormatOptions) => new Date(time * 1000).toLocaleString('en-GB', { ...options, timeZone: 'UTC' });
const monthDay = (time: number) => date(time, { day: 'numeric', month: 'short' });
const timeOfDay = (time: number) => date(time, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const timestamp = (time: number) => `${monthDay(time)}, ${timeOfDay(time)}`;
const duration = (seconds: number) => `${Math.floor(seconds / 60)}m ${String(Math.floor(seconds % 60)).padStart(2, '0')}s`;
const icon = (name: string) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const jobs: Job[] = [];
const sampleVolumes = [28, 21, 34, 26, 19, 31, 23, 37, 24, 30, 18];
for (let daysAgo = 29; daysAgo >= 0; daysAgo--) {
    const bucketStart = midnight(clock) - daysAgo * day;
    const count = sampleVolumes[daysAgo % sampleVolumes.length];
    const sampleEnd = daysAgo === 0 ? clock - 12 * 60 : bucketStart + 23 * hour;
    for (let index = 1; index <= count; index++) {
        const id = 4001 + jobs.length;
        const finished = bucketStart + Math.floor((index * (sampleEnd - bucketStart)) / count);
        const runtime = 87 + ((id * 47) % 601);
        jobs.push({
            id,
            task: tasks[id % tasks.length],
            runtime,
            queued: finished - runtime - 15,
            started: finished - runtime,
            finished,
            limit: limits.minutes,
            result: id % 23 === 0 ? 'Failed' : 'Succeeded',
        });
    }
}
const addLiveJob = (task: Task, queued: number, runtime: number, started?: number) =>
    jobs.push({ id: 4001 + jobs.length, task, queued, runtime, started, limit: started === undefined ? undefined : limits.minutes });
addLiveJob(tasks[0], clock - 266, 434, clock - 258);
addLiveJob(tasks[1], clock - 113, 354, clock - 106);
addLiveJob(tasks[2], clock - 40, 301);

const running = () => jobs.filter((job) => job.started !== undefined && job.finished === undefined);
const queued = () => jobs.filter((job) => job.started === undefined);
const completed = () => jobs.filter((job): job is Job & { finished: number } => job.finished !== undefined);
const startedDuration = (job: Job) => (job.started === undefined ? 0 : (job.finished ?? clock) - job.started);
const startAvailable = () => {
    const slots = Math.max(0, limits.runners - running().length);
    for (const job of queued().slice(0, slots)) {
        job.started = clock;
        job.limit = limits.minutes;
    }
};
const statusOf = (job: Job) => job.result ?? (job.started === undefined ? 'Queued' : 'Running');
const badge = (job: Job) => `<span class="status ${statusOf(job).toLowerCase().replace(' ', '-')}"><i></i>${statusOf(job)}</span>`;

function drawSummary() {
    const start = midnight(clock) - (period - 1) * day;
    const records = completed().filter((job) => job.finished >= start);
    const successes = records.filter((job) => job.result === 'Succeeded').length;
    const durations = records.map(startedDuration).sort((a, b) => a - b);
    const middle = Math.floor(durations.length / 2);
    const median = durations.length % 2 ? durations[middle] : (durations[middle - 1] + durations[middle]) / 2;
    const metrics = [
        {
            label: 'Completed jobs',
            value: records.length.toLocaleString(),
            note: `Across ${new Set(records.map((job) => job.task.repo)).size} repositories`,
            glyph: 'jobs',
        },
        {
            label: 'Success rate',
            value: records.length ? `${((successes / records.length) * 100).toFixed(1)}%` : '—',
            note: `${successes} succeeded · ${records.length - successes} failed`,
            glyph: 'success',
        },
        { label: 'Median duration', value: durations.length ? duration(Math.round(median)) : '—', note: 'Per completed job', glyph: 'clock' },
        {
            label: 'Runner-hours',
            value: (durations.reduce((sum, seconds) => sum + seconds, 0) / hour).toFixed(1),
            note: 'Completed job runtime',
            glyph: 'chip',
        },
    ];
    el('metrics').innerHTML = metrics
        .map(
            (metric) =>
                `<article class="metric"><div class="metric-label"><h3>${metric.label}</h3>${icon(metric.glyph)}</div><strong>${metric.value}</strong><p>${metric.note}</p></article>`
        )
        .join('');
    document
        .querySelectorAll<HTMLButtonElement>('[data-period]')
        .forEach((button) => button.setAttribute('aria-pressed', String(Number(button.dataset.period) === period)));

    const daily = period !== 1;
    const interval = daily ? day : hour;
    const count = daily ? period : Math.floor((clock - start) / hour) + 1;
    const buckets = Array.from({ length: count }, (_, index) => {
        const time = start + index * interval;
        return {
            label: daily ? monthDay(time) : timeOfDay(time),
            x: daily ? `${new Date(time * 1000).getUTCDate()}` : timeOfDay(time).slice(0, 2),
            value: 0,
        };
    });
    for (const job of records) buckets[Math.floor((job.finished - start) / interval)].value++;
    const step = Math.max(1, Math.ceil(Math.max(...buckets.map((bucket) => bucket.value)) / 4));
    const axis = [4, 3, 2, 1, 0].map((tick) => `<span>${tick * step}</span>`).join('');
    const bars = buckets
        .map((bucket, index) => {
            const showLabel = count <= 8 || index === count - 1 || (index % Math.ceil(count / 6) === 0 && index < count - 2);
            const label = count <= 8 ? bucket.label : bucket.x;
            return `<div class="bucket" title="${bucket.label}: ${bucket.value} jobs"><div class="bar-track"><div class="bar" style="height:${(100 * bucket.value) / (4 * step)}%">${count <= 8 ? `<span>${bucket.value}</span>` : ''}</div></div><span class="x-label">${showLabel ? label : ''}</span></div>`;
        })
        .join('');
    el('chart').innerHTML =
        `<div class="plot" role="img" aria-label="${records.length} completed jobs by ${daily ? 'day' : 'hour'}, UTC"><div class="y-labels">${axis}</div><div class="bars" style="--buckets:${count}">${bars}</div></div>`;
    el('chart-values').innerHTML = buckets.map(({ label, value }) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('');
    el('chart-range').textContent = daily
        ? `${monthDay(start)} – ${monthDay(clock)} ${date(clock, { year: 'numeric' })}`
        : `${monthDay(clock)} ${date(clock, { year: 'numeric' })}`;
    el('chart-grain').textContent = daily ? 'Daily totals · UTC' : 'Hourly totals · UTC';
}

function drawFleet() {
    const active = running();
    el('capacity').textContent = `${active.length} / ${limits.runners} slots`;
    const live = [...active, ...queued()];
    el('active-jobs').innerHTML = live.length
        ? live
              .map(
                  (job) =>
                      `<button class="live-job" type="button" data-job="${job.id}"><span class="job-info"><strong>${job.task.name}</strong><small>${job.task.repo} <b>·</b> #${job.id}</small></span><span class="job-state">${badge(job)}<small>${job.started === undefined ? `${duration(clock - job.queued)} wait` : duration(startedDuration(job))}</small></span></button>`
              )
              .join('')
        : '<p class="empty-fleet">All sample jobs have finished.</p>';
    el<HTMLButtonElement>('simulate').disabled = !active.length;
    el('sim-hint').textContent = active.length ? 'Advances the demo clock.' : 'Reload to replay the demo.';
    el('snapshot-clock').textContent = `${timestamp(clock)} UTC`;
}

function drawHistory() {
    const filter = el<HTMLSelectElement>('result-filter').value;
    const history = completed()
        .filter((job) => filter === 'all' || (job.result === 'Succeeded') === (filter === 'success'))
        .sort((a, b) => b.finished - a.finished || b.id - a.id);
    const offset = page * pageSize;
    el('history-rows').innerHTML = history
        .slice(offset, offset + pageSize)
        .map(
            (job) =>
                `<tr><td><button class="history-job" type="button" data-job="${job.id}"><strong>${job.task.name}</strong><small>#${job.id}</small></button></td><td class="mono">${job.task.repo}</td><td>${badge(job)}</td><td class="tabular">${duration(startedDuration(job))}</td><td class="time-cell">${timestamp(job.finished)}</td></tr>`
        )
        .join('');
    el('history-count').textContent = `${offset + 1}–${Math.min(offset + pageSize, history.length)} of ${history.length.toLocaleString()} jobs`;
    el<HTMLButtonElement>('previous').disabled = page === 0;
    el<HTMLButtonElement>('next').disabled = offset + pageSize >= history.length;
}

function draw() {
    drawSummary();
    drawFleet();
    drawHistory();
}

function showJob(job: Job) {
    el('job-id').textContent = `Sample job / #${job.id}`;
    el('job-title').textContent = job.task.name;
    const facts = [
        ['Repository', `cinder-lab / ${job.task.repo}`],
        ['Branch', `${icon('branch')} ${job.task.branch}`],
        ['Runner', job.started === undefined ? 'Awaiting a slot' : `runner-${job.id}`],
        ['Profile', 'Linux · x64 · 2 vCPU'],
        ['Queued', `${timestamp(job.queued)} UTC`],
        ['Started', job.started === undefined ? 'Not started' : `${timestamp(job.started)} UTC`],
        ['Finished', job.finished === undefined ? 'Not finished' : `${timestamp(job.finished)} UTC`],
        ['Run duration', job.started === undefined ? '—' : duration(startedDuration(job))],
        ['Runtime limit', job.limit === undefined ? 'Set when assigned' : `${job.limit} ${job.limit === 1 ? 'minute' : 'minutes'}`],
    ];
    el('job-details').innerHTML =
        `${badge(job)}<dl class="facts">${facts.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
    el<HTMLDialogElement>('job-dialog').showModal();
}

document.querySelector('.periods')!.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-period]');
    if (!button) return;
    period = Number(button.dataset.period);
    drawSummary();
    el('announcement').textContent = `Showing ${period === 1 ? 'today' : `the last ${period} days`}.`;
});
document.addEventListener('click', (event) => {
    const target = event.target as Element;
    const jobButton = target.closest<HTMLButtonElement>('[data-job]');
    if (jobButton) showJob(jobs.find((job) => job.id === Number(jobButton.dataset.job))!);
    if (target.closest('[data-close]')) target.closest('dialog')!.close();
});
el('simulate').addEventListener('click', () => {
    const finishTime = (job: Job) => job.started! + Math.min(job.runtime, job.limit! * 60);
    const [job] = running().sort((a, b) => finishTime(a) - finishTime(b));
    clock = finishTime(job);
    job.finished = clock;
    job.result = job.runtime > job.limit! * 60 ? 'Timed out' : 'Succeeded';
    startAvailable();
    draw();
    if (running().length) el('sim-hint').textContent = `${job.task.name} ${job.result.toLowerCase()}.`;
    else el('fleet-title').focus();
    el('announcement').textContent = `${job.task.name} ${job.result.toLowerCase()}. ${running().length} running, ${queued().length} queued.`;
});
el('edit-limits').addEventListener('click', () => {
    el<HTMLInputElement>('max-runners').value = String(limits.runners);
    el<HTMLInputElement>('max-runtime').value = String(limits.minutes);
    el<HTMLDialogElement>('limits-dialog').showModal();
});
el('limits-form').addEventListener('submit', (event) => {
    event.preventDefault();
    limits.runners = el<HTMLInputElement>('max-runners').valueAsNumber;
    limits.minutes = el<HTMLInputElement>('max-runtime').valueAsNumber;
    startAvailable();
    drawFleet();
    el('sim-hint').textContent = 'Demo limits saved.';
    el<HTMLDialogElement>('limits-dialog').close();
    el('announcement').textContent = `Demo limits saved. ${running().length} of ${limits.runners} runner slots in use.`;
});
el('result-filter').addEventListener('change', () => {
    page = 0;
    drawHistory();
});
for (const [id, delta] of [
    ['previous', -1],
    ['next', 1],
] as const) {
    el(id).addEventListener('click', () => {
        page += delta;
        drawHistory();
        if (el<HTMLButtonElement>(id).disabled) el(id === 'next' ? 'previous' : 'next').focus();
        el('announcement').textContent = el('history-count').textContent;
    });
}
draw();
