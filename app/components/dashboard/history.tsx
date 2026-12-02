import { useMemo, useState, type ReactNode } from 'react';
import { BranchLink, CommitLink, PullRequestLink, RepositoryLink } from '~/components/app/github-link';
import { Segmented } from '~/components/app/segmented';
import {
    createColumnHelper,
    flexRender,
    getCoreRowModel,
    getFilteredRowModel,
    getPaginationRowModel,
    useReactTable,
    type ColumnDef,
    type ColumnFiltersState,
} from '@tanstack/react-table';
import { Link } from '@tanstack/react-router';
import { JobBadge } from '~/components/dashboard/job-badge';
import { Help } from '~/components/dashboard/job-field';
import { Button } from '~/components/ui/button';
import { Card } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { Label } from '~/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '~/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import {
    changeOutcomes,
    claimedLaunches,
    cost,
    costHelp,
    historyPeriod,
    money,
    result,
    results,
    runKey,
    type Change,
    type Launch,
    type Records,
    type Snapshot,
} from '~/lib/activity';
import { clock, commitUrl, duration, pullRequestUrl, quantity, runtime, shortDate } from '~/lib/jobs';
import { historyViews, type HistoryView } from '~/lib/search';
import type { Job } from '~/lib/proof';

type Row = { job: Job; launch: Launch | undefined };

const column = createColumnHelper<Row>();
const allOutcomes = 'all';

type RunCellProps = { repoId: number; runId: number; jobId?: number; prefix?: ReactNode; label?: string; name?: string; children: ReactNode };

function RunCell({ repoId, runId, jobId, prefix, label, name, children }: RunCellProps): ReactNode {
    return (
        <div className="flex min-h-14 flex-col items-start justify-center gap-0.5 px-2 [&_a:not([data-primary])]:relative [&_a:not([data-primary])]:z-10">
            <span className="flex flex-wrap items-center gap-x-2 font-semibold">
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

type CardProps = { filter: string | null; onClearFilter: () => void; toggle: ReactNode };

type TableCardProps<T> = CardProps & {
    title: string;
    noun: string;
    data: T[];
    columns: ColumnDef<T, any>[];
    outcomes: readonly string[];
};

function TableCard<T>({ title, noun, data, columns, outcomes, filter, onClearFilter, toggle }: TableCardProps<T>): ReactNode {
    const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
    const table = useReactTable({
        data,
        columns,
        state: { columnFilters },
        onColumnFiltersChange: setColumnFilters,
        getCoreRowModel: getCoreRowModel(),
        getFilteredRowModel: getFilteredRowModel(),
        getPaginationRowModel: getPaginationRowModel(),
        initialState: { pagination: { pageSize: 10 } },
    });
    const outcomeColumn = table.getColumn('outcome')!;
    return (
        <Card id="history" role="region" aria-labelledby="history-title" className="gap-0 overflow-hidden py-0">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4 sm:p-5">
                <div>
                    <p className="eyebrow">History</p>
                    <h2 id="history-title" className="mt-2 text-xl leading-none font-semibold">
                        {title}
                    </h2>
                    {filter && <p className="text-muted-foreground mt-2 text-xs">Matches from all {historyPeriod} days, not just the range above.</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {toggle}
                    {filter && (
                        <Button variant="secondary" className="h-auto min-h-10 max-w-full whitespace-normal" onClick={onClearFilter}>
                            <span className="min-w-0 wrap-anywhere">{filter}</span>
                            <span className="sr-only">, remove filter</span>
                            <Icon name="xmark" size={12} />
                        </Button>
                    )}
                    <Label htmlFor="outcome-filter" className="text-muted-foreground text-xs">
                        Outcome
                    </Label>
                    <Select
                        name="outcome"
                        value={(outcomeColumn.getFilterValue() as string) ?? allOutcomes}
                        onValueChange={(value) => outcomeColumn.setFilterValue(value === allOutcomes ? undefined : value)}
                    >
                        <SelectTrigger id="outcome-filter" className="bg-card min-w-40 data-[size=default]:h-10">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={allOutcomes} className="min-h-10">
                                All outcomes
                            </SelectItem>
                            {outcomes.map((option) => (
                                <SelectItem key={option} value={option} className="min-h-10">
                                    {option}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            </div>
            {table.getRowModel().rows.length ? (
                <Table containerProps={{ role: 'region', 'aria-label': title, tabIndex: 0, className: 'focus-visible:-outline-offset-2' }}>
                    <TableHeader className="bg-muted">
                        {table.getHeaderGroups().map((group) => (
                            <TableRow key={group.id}>
                                {group.headers.map((header) => (
                                    <TableHead key={header.id} className="text-muted-foreground px-3 text-xs first:ps-5 last:pe-5">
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
                                {row.getVisibleCells().map((cell) => (
                                    <TableCell key={cell.id} className="px-3 first:ps-3 last:pe-5">
                                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                                    </TableCell>
                                ))}
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            ) : (
                <p className="text-muted-foreground px-5 py-8 text-sm">
                    {filter
                        ? `Nothing in the last ${historyPeriod} days matches this selection. Open older jobs from search.`
                        : 'Nothing matches this selection.'}
                </p>
            )}
            <nav aria-label="History pages" className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 sm:px-5">
                <p role="status" className="text-muted-foreground text-xs tabular-nums">
                    {quantity(table.getFilteredRowModel().rows.length, noun)} · page {table.getState().pagination.pageIndex + 1} of{' '}
                    {Math.max(table.getPageCount(), 1)}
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
        </Card>
    );
}

type JobTableProps = CardProps & { records: Records; runs: Snapshot['runs']; snapshotAt: string };

function JobTable({ records, runs, snapshotAt, ...card }: JobTableProps): ReactNode {
    const data = useMemo(() => {
        const claimed = claimedLaunches(records.launches);
        return records.jobs
            .filter((job) => job.status === 'completed')
            .map((job) => ({ job, launch: claimed.get(job.id) }))
            .reverse();
    }, [records]);
    const columns = useMemo(
        () => [
            column.accessor((row) => row.job.name, {
                id: 'name',
                header: 'Job',
                cell: ({ row }) => {
                    const { job } = row.original;
                    const pullRequest = runs[runKey(job)].pullRequest;
                    return (
                        <RunCell repoId={job.repoId} runId={job.runId} jobId={job.id} label={job.name}>
                            <span className="text-muted-foreground flex flex-wrap items-center gap-x-1.5 font-mono text-xs">
                                <RepositoryLink repository={job.repository} /> · {shortDate(job.createdAt)} {clock(job.createdAt)}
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
                filterFn: 'equalsString',
                cell: ({ getValue }) => <JobBadge result={getValue()} />,
            }),
            column.display({
                id: 'duration',
                header: 'Duration',
                cell: ({ row }) => {
                    const seconds = runtime(row.original.job, snapshotAt);
                    return <span className="tabular-nums">{seconds === null ? 'Not started' : duration(seconds)}</span>;
                },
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
        [runs, snapshotAt]
    );
    return <TableCard title="Recent jobs" noun="job" data={data} columns={columns} outcomes={results} {...card} />;
}

const change = createColumnHelper<Change>();

const changeColumns = [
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
                >
                    <span className="text-muted-foreground flex flex-wrap items-center gap-x-1.5 font-mono text-xs">
                        <RepositoryLink repository={repository} /> · <CommitLink repository={repository} sha={sha} /> ·{' '}
                        {quantity(workflows, 'workflow')}
                    </span>
                    <span className="text-muted-foreground font-mono text-xs">
                        Last activity {shortDate(activeAt)} {clock(activeAt)}
                    </span>
                </RunCell>
            );
        },
    }),
    change.accessor('outcome', { header: 'Outcome', filterFn: 'equalsString', cell: ({ getValue }) => <JobBadge result={getValue()} /> }),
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

type HistoryProps = JobTableProps & Omit<CardProps, 'toggle'> & { view: HistoryView; onViewChange: (view: HistoryView) => void; changes: Change[] };

export function History({ view, onViewChange, changes, records, runs, snapshotAt, ...card }: Omit<HistoryProps, 'toggle'>): ReactNode {
    const toggle = <Segmented label="History view" value={view} options={historyViews} onChange={onViewChange} />;
    return view === 'jobs' ? (
        <JobTable key={view} records={records} runs={runs} snapshotAt={snapshotAt} toggle={toggle} {...card} />
    ) : (
        <TableCard
            key={view}
            title="Recent pull requests"
            noun="row"
            data={changes}
            columns={changeColumns}
            outcomes={changeOutcomes}
            toggle={toggle}
            {...card}
        />
    );
}
