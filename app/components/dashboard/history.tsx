import { useMemo, type ReactNode } from 'react';
import { BranchLink, CommitLink, PullRequestLink, RepositoryLink } from '~/components/app/github-link';
import { RelativeTime } from '~/components/app/relative-time';
import { Segmented } from '~/components/app/segmented';
import {
    createColumnHelper,
    createPaginatedRowModel,
    flexRender,
    rowPaginationFeature,
    tableFeatures,
    useTable,
    type ColumnDef,
    type RowData,
} from '@tanstack/react-table';
import { Link } from '@tanstack/react-router';
import { JobBadge } from '~/components/dashboard/job-badge';
import { Help } from '~/components/dashboard/job-field';
import { Button } from '~/components/ui/button';
import { Card } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { Skeleton } from '~/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '~/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { cost, costHelp, periodPhrase, result, type Change, type Period } from '~/lib/activity';
import { commitUrl, pullRequestUrl, runtime } from '~/lib/jobs';
import { historyOutcomes, historyViews, type HistoryJob, type HistoryRows, type HistoryView } from '~/lib/search';
import { cn } from '~/lib/utils';
import { duration, money, quantity } from '~/lib/format';

const numeric = ['duration', 'cost', 'seconds'];

const primary = ['name', 'key'];
const features = tableFeatures({ rowPaginationFeature, paginatedRowModel: createPaginatedRowModel() });
const column = createColumnHelper<typeof features, HistoryJob>();

function runText(job: HistoryJob['job'], snapshotAt: string) {
    const seconds = runtime(job, snapshotAt);
    return seconds === null ? 'Not started' : duration(seconds);
}

type RunCellProps = {
    repoId: number;
    runId: number;
    jobId?: number;
    prefix?: ReactNode;
    label?: string;
    name?: string;
    summary: ReactNode;
    children: ReactNode;
};

function RunCell({ repoId, runId, jobId, prefix, label, name, summary, children }: RunCellProps): ReactNode {
    return (
        <div className="flex min-h-14 flex-col items-start justify-center gap-0.5 px-2 [&_a:not([data-primary])]:relative [&_a:not([data-primary])]:z-10 [&_time]:relative [&_time]:z-10">
            <span className={cn('flex items-center gap-x-2 font-semibold', label && 'flex-wrap')}>
                {prefix}
                <Link
                    to="/runs/$repoId/$runId"
                    params={{ repoId, runId }}
                    search={{ job: jobId }}
                    aria-label={name}
                    data-primary
                    className="inline-flex min-h-8 min-w-8 items-center gap-1.5 outline-none after:absolute after:inset-0"
                >
                    {label}
                    <Icon name="chevron-right" size={10} className="text-muted-foreground" />
                </Link>
            </span>
            {children}
            <span className="flex items-center gap-2 py-0.5 text-xs tabular-nums sm:hidden">{summary}</span>
        </div>
    );
}

function GitHubButton({ href, label }: { href: string; label: string }): ReactNode {
    return (
        <Button asChild variant="ghost" size="icon" className="relative z-10 size-11">
            <a href={href} target="_blank" rel="noopener noreferrer" aria-label={label}>
                <Icon name="github" size={18} />
            </a>
        </Button>
    );
}

type CardProps = {
    toggle: ReactNode;
    outcome: string | undefined;
    onOutcome: (outcome: string | undefined) => void;
    error?: Error | null;
    retrying?: boolean;
    onRetry?: () => void;
};

type TableCardProps<T extends RowData> = CardProps & {
    title: string;
    none: string;
    unmatched: string;
    noun: string;
    data: T[] | undefined;
    columns: ColumnDef<typeof features, T, any>[];
    outcomes: readonly string[];
};

const allOutcomes = 'all';

const noRows: never[] = [];

function Pending({ error, retrying, onRetry }: Pick<CardProps, 'error' | 'retrying' | 'onRetry'>): ReactNode {
    if (error) {
        return (
            <div role="alert" className="flex flex-wrap items-center gap-3 px-5 py-8 text-sm">
                <p className="text-destructive">History could not be loaded.</p>
                <Button variant="outline" size="sm" pending={retrying} onClick={onRetry}>
                    Try again
                </Button>
            </div>
        );
    }
    return (
        <div role="status" aria-label="Loading history" className="space-y-3 px-5 py-5">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
        </div>
    );
}

function TableCard<T extends RowData>({
    title,
    none,
    unmatched,
    noun,
    data,
    columns,
    outcomes,
    toggle,
    outcome,
    onOutcome,
    error,
    retrying,
    onRetry,
}: TableCardProps<T>): ReactNode {
    const table = useTable({
        features,
        data: data ?? noRows,
        columns,
        initialState: { pagination: { pageIndex: 0, pageSize: 10 } },
    });
    const filtered = outcome !== undefined && outcomes.includes(outcome);
    return (
        <Card role="region" aria-labelledby="history-title" className="gap-0 overflow-hidden py-0">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4 sm:p-5">
                <div>
                    <p className="eyebrow">History</p>
                    <h2 id="history-title" className="section-title mt-2">
                        {title}
                    </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
                    {toggle}
                    <Select value={filtered ? outcome : allOutcomes} onValueChange={(value) => onOutcome(value === allOutcomes ? undefined : value)}>
                        <SelectTrigger aria-label="Outcome" className="bg-card min-w-40 data-[size=default]:h-10.5 max-sm:min-w-0 max-sm:flex-1">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={allOutcomes}>All outcomes</SelectItem>
                            {outcomes.map((option) => (
                                <SelectItem key={option} value={option}>
                                    {option}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            </div>
            {!data ? (
                <Pending error={error} retrying={retrying} onRetry={onRetry} />
            ) : table.getRowModel().rows.length ? (
                <Table containerProps={{ role: 'region', 'aria-label': title, tabIndex: 0, className: 'focus-visible:-outline-offset-2' }}>
                    <TableHeader className="bg-muted">
                        {table.getHeaderGroups().map((group) => (
                            <TableRow key={group.id}>
                                {group.headers.map((header) => (
                                    <TableHead
                                        key={header.id}
                                        data-numeric={numeric.includes(header.column.id) || undefined}
                                        className={cn(
                                            'text-muted-foreground px-3 text-xs font-semibold tracking-wide uppercase first:ps-5 last:pe-5 data-[numeric]:text-right',
                                            !primary.includes(header.column.id) && 'max-sm:hidden'
                                        )}
                                    >
                                        {flexRender(header.column.columnDef.header, header.getContext())}
                                    </TableHead>
                                ))}
                            </TableRow>
                        ))}
                    </TableHeader>
                    <TableBody>
                        {table.getRowModel().rows.map((row) => (
                            <TableRow
                                key={row.id}
                                className="has-[[data-primary]:focus-visible]:outline-ring relative transform-[translate(0)] [clip-path:inset(0)] has-[[data-primary]:focus-visible]:outline-2 has-[[data-primary]:focus-visible]:-outline-offset-2"
                            >
                                {row.getAllCells().map((cell) => (
                                    <TableCell
                                        key={cell.id}
                                        className={cn(
                                            'px-3 first:ps-3 last:pe-5',
                                            numeric.includes(cell.column.id) && 'text-right tabular-nums',
                                            primary.includes(cell.column.id) ? 'whitespace-normal' : 'max-sm:hidden'
                                        )}
                                    >
                                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                                    </TableCell>
                                ))}
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            ) : (
                <p className="text-muted-foreground px-5 py-8 text-sm">{filtered ? unmatched : none}</p>
            )}
            {data !== undefined && data.length > 0 && (
                <nav aria-label="History pages" className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 sm:px-5">
                    <p role="status" className="text-muted-foreground text-xs tabular-nums">
                        {quantity(data.length, noun)} · page {table.state.pagination.pageIndex + 1} of {Math.max(table.getPageCount(), 1)}
                    </p>
                    <div className="flex gap-2">
                        <Button variant="outline" className="min-h-10" disabled={!table.getCanPreviousPage()} onClick={() => table.previousPage()}>
                            <Icon name="chevron-left" size={12} />
                            Previous
                        </Button>
                        <Button variant="outline" className="min-h-10" disabled={!table.getCanNextPage()} onClick={() => table.nextPage()}>
                            Next
                            <Icon name="chevron-right" size={12} />
                        </Button>
                    </div>
                </nav>
            )}
        </Card>
    );
}

type JobTableProps = CardProps & { rows: HistoryRows | undefined; days: Period };

function JobTable({ rows, days, ...card }: JobTableProps): ReactNode {
    const snapshotAt = rows?.snapshotAt ?? '';
    const columns = useMemo(
        () => [
            column.accessor((row) => row.job.name, {
                id: 'name',
                header: 'Job',
                cell: ({ row }) => {
                    const { job, pullRequest } = row.original;
                    return (
                        <RunCell
                            repoId={job.repoId}
                            runId={job.runId}
                            jobId={job.id}
                            label={job.name}
                            summary={
                                <>
                                    <JobBadge result={result(job, row.original.launch)} compact />
                                    {runText(job, snapshotAt)} · {money(cost(row.original.launch, snapshotAt))}
                                </>
                            }
                        >
                            <span className="text-muted-foreground flex flex-wrap items-center gap-x-1.5 font-mono text-xs">
                                <RepositoryLink repository={job.repository} /> · <RelativeTime value={job.createdAt} since={snapshotAt} />
                            </span>
                            <span className="text-muted-foreground flex flex-wrap items-center gap-x-1.5 font-mono text-xs">
                                <BranchLink repository={job.repository} branch={job.branch} />
                                {pullRequest && <PullRequestLink repository={job.repository} number={pullRequest.number} />}
                            </span>
                        </RunCell>
                    );
                },
            }),
            column.accessor((row) => result(row.job, row.launch), {
                id: 'outcome',
                header: 'Outcome',
                cell: ({ getValue }) => <JobBadge result={getValue()} />,
            }),
            column.display({
                id: 'duration',
                header: 'Duration',
                cell: ({ row }) => <span className="tabular-nums">{runText(row.original.job, snapshotAt)}</span>,
            }),
            column.display({
                id: 'cost',
                header: () => (
                    <span className="inline-flex items-center gap-1">
                        Estimated cost
                        <Help field="Estimated cost per job">{costHelp}</Help>
                    </span>
                ),
                cell: ({ row }) => <span className="tabular-nums">{money(cost(row.original.launch, snapshotAt))}</span>,
            }),
            column.display({
                id: 'github',
                header: 'GitHub',
                cell: ({ row }) => <GitHubButton href={row.original.job.htmlUrl} label={`View ${row.original.job.name} on GitHub`} />,
            }),
        ],
        [snapshotAt]
    );
    return (
        <TableCard
            title="Recent jobs"
            none={`No finished jobs ${periodPhrase(days)}.`}
            unmatched={`No jobs match these filters ${periodPhrase(days)}.`}
            noun="job"
            data={rows?.jobs}
            columns={columns}
            outcomes={historyOutcomes.jobs}
            {...card}
        />
    );
}

const change = createColumnHelper<typeof features, Change>();

const changeColumns = (snapshotAt: string) => [
    change.accessor('key', {
        header: 'Pull request or branch',
        cell: ({ row }) => {
            const { repoId, runId, pullRequest, branch, repository, sha, workflows, activeAt } = row.original;
            return (
                <RunCell
                    repoId={repoId}
                    runId={runId}
                    prefix={
                        pullRequest ? (
                            <PullRequestLink repository={repository} number={pullRequest.number} />
                        ) : (
                            <BranchLink repository={repository} branch={branch} />
                        )
                    }
                    label={pullRequest?.title}
                    name={pullRequest?.title ? undefined : `Latest run on ${branch}`}
                    summary={
                        <>
                            <JobBadge result={row.original.outcome} compact />
                            {duration(row.original.seconds)}
                        </>
                    }
                >
                    <span className="text-muted-foreground flex flex-wrap items-center gap-x-1.5 font-mono text-xs">
                        <RepositoryLink repository={repository} /> · <CommitLink repository={repository} sha={sha} /> ·{' '}
                        {quantity(workflows, 'workflow')}
                    </span>
                    <span className="text-muted-foreground font-mono text-xs">
                        Last activity <RelativeTime value={activeAt} since={snapshotAt} />
                    </span>
                </RunCell>
            );
        },
    }),
    change.accessor('outcome', { header: 'Outcome', cell: ({ getValue }) => <JobBadge result={getValue()} /> }),
    change.accessor('seconds', { header: 'Job time', cell: ({ getValue }) => <span className="tabular-nums">{duration(getValue())}</span> }),
    change.display({
        id: 'github',
        header: 'GitHub',
        cell: ({ row: { original } }) => (
            <GitHubButton
                href={
                    original.pullRequest
                        ? pullRequestUrl(original.repository, original.pullRequest.number)
                        : commitUrl(original.repository, original.sha)
                }
                label={
                    original.pullRequest ? `View pull request #${original.pullRequest.number} on GitHub` : `View ${original.branch} commit on GitHub`
                }
            />
        ),
    }),
];

type HistoryProps = Omit<JobTableProps, 'toggle'> & { view: HistoryView; onViewChange: (view: HistoryView) => void };

export function History({ view, onViewChange, rows, days, ...card }: HistoryProps): ReactNode {
    const snapshotAt = rows?.snapshotAt ?? '';
    const columns = useMemo(() => changeColumns(snapshotAt), [snapshotAt]);
    const toggle = <Segmented label="History view" value={view} options={historyViews} onChange={onViewChange} />;
    return view === 'jobs' ? (
        <JobTable key={view} rows={rows} days={days} toggle={toggle} {...card} />
    ) : (
        <TableCard
            key={view}
            title="Recent pull requests"
            none={`No pull requests ${periodPhrase(days)}.`}
            unmatched={`No pull requests match these filters ${periodPhrase(days)}.`}
            noun="row"
            data={rows?.changes}
            columns={columns}
            outcomes={historyOutcomes.pulls}
            toggle={toggle}
            {...card}
        />
    );
}
