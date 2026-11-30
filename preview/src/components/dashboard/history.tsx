import { useMemo, useState, type ReactNode } from 'react';
import {
    createColumnHelper,
    flexRender,
    getCoreRowModel,
    getFacetedRowModel,
    getFacetedUniqueValues,
    getFilteredRowModel,
    useReactTable,
    type ColumnFiltersState,
} from '@tanstack/react-table';
import { EstimatedCost } from '~/components/dashboard/estimated-cost';
import { JobBadge } from '~/components/dashboard/job-badge';
import { JobDialog } from '~/components/dashboard/job-dialog';
import { Button } from '~/components/ui/button';
import { Card } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { Label } from '~/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '~/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { duration, outcome, runtime, shortDate } from '~/lib/jobs';
import type { Job } from '../../../proof';

const column = createColumnHelper<Job>();
const allOutcomes = 'all';

export function History({ records, snapshotAt }: { records: readonly Job[]; snapshotAt: string }): ReactNode {
    const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
    const data = useMemo(() => records.filter((job) => job.status === 'completed').reverse(), [records]);
    const columns = useMemo(
        () => [
            column.accessor('name', {
                header: 'Job',
                cell: ({ row: { original: job } }) => (
                    <JobDialog
                        job={job}
                        snapshotAt={snapshotAt}
                        trigger={
                            <Button variant="ghost" className="h-auto min-h-14 flex-col items-start gap-0.5 px-2 text-left whitespace-normal">
                                <span className="inline-flex items-center gap-1.5 font-semibold">
                                    {job.name}
                                    <Icon name="chevron-right" size={10} className="text-muted-foreground" />
                                </span>
                                <span className="text-muted-foreground font-mono text-xs">
                                    Attempt {job.attempt} · {shortDate(job.createdAt)}
                                </span>
                            </Button>
                        }
                    />
                ),
            }),
            column.accessor((job) => outcome(job), {
                id: 'outcome',
                header: 'Outcome',
                filterFn: 'equalsString',
                cell: ({ row }) => <JobBadge job={row.original} />,
            }),
            column.display({
                id: 'duration',
                header: 'Duration',
                cell: ({ row }) => {
                    const run = runtime(row.original, snapshotAt);
                    return <span className="tabular-nums">{run === null ? 'Not started' : duration(run)}</span>;
                },
            }),
            column.display({ id: 'cost', header: 'Estimated cost', cell: () => <EstimatedCost /> }),
            column.display({
                id: 'github',
                header: 'GitHub',
                cell: ({ row: { original: job } }) => (
                    <Button asChild variant="ghost" size="icon" className="size-11">
                        <a href={job.htmlUrl} target="_blank" rel="noopener noreferrer" aria-label={`View attempt ${job.attempt} on GitHub`}>
                            <Icon name="github" size={18} />
                        </a>
                    </Button>
                ),
            }),
        ],
        [snapshotAt]
    );
    const table = useReactTable({
        data,
        columns,
        state: { columnFilters },
        onColumnFiltersChange: setColumnFilters,
        getCoreRowModel: getCoreRowModel(),
        getFilteredRowModel: getFilteredRowModel(),
        getFacetedRowModel: getFacetedRowModel(),
        getFacetedUniqueValues: getFacetedUniqueValues(),
    });
    const outcomeColumn = table.getColumn('outcome')!;
    return (
        <Card role="region" aria-labelledby="history-title" className="gap-0 overflow-hidden py-0">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4 sm:p-5">
                <div>
                    <p className="eyebrow">History</p>
                    <h2 id="history-title" className="mt-2 text-xl leading-none font-semibold">
                        Recent jobs
                    </h2>
                </div>
                <div className="flex items-center gap-2">
                    <Label htmlFor="outcome-filter" className="text-muted-foreground text-xs">
                        Outcome
                    </Label>
                    <Select
                        name="outcome"
                        value={(outcomeColumn.getFilterValue() as string) ?? allOutcomes}
                        onValueChange={(value) => outcomeColumn.setFilterValue(value === allOutcomes ? undefined : value)}
                    >
                        <SelectTrigger id="outcome-filter" className="bg-card min-w-36 data-[size=default]:h-10">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={allOutcomes} className="min-h-10">
                                All outcomes
                            </SelectItem>
                            {[...outcomeColumn.getFacetedUniqueValues().keys()].map((result: string) => (
                                <SelectItem key={result} value={result} className="min-h-10">
                                    {result}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            </div>
            {table.getRowModel().rows.length ? (
                <Table
                    containerProps={{ role: 'region', 'aria-label': 'Completed attempts', tabIndex: 0, className: 'focus-visible:-outline-offset-2' }}
                >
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
                            <TableRow key={row.id}>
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
                <p className="text-muted-foreground px-5 py-8 text-sm">No completed jobs match this selection.</p>
            )}
        </Card>
    );
}
