import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { BranchLink, CommitLink, PullRequestLink, RepositoryLink } from '~/components/app/github-link';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { JobBadge } from '~/components/dashboard/job-badge';
import { JobDialog } from '~/components/dashboard/job-dialog';
import { Button } from '~/components/ui/button';
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandLoading } from '~/components/ui/command';
import { DialogClose } from '~/components/ui/dialog';
import { Icon } from '~/components/ui/icon';
import { clock, quantity, shortDate } from '~/lib/jobs';
import { searchSchema, type Filter, type JobMatch } from '~/lib/search';
import { searchQuery } from '~/lib/snapshot';
import { cn } from '~/lib/utils';

const subscribe = () => () => {};
const isApple = () => /Mac|iPhone|iPad/.test(navigator.platform);
const item = 'min-h-11 flex-col items-start gap-0.5 py-2';
const detail = 'text-muted-foreground text-xs wrap-anywhere';

export function JobSearch({ snapshotAt, onFilter }: { snapshotAt: string; onFilter: () => void }): ReactNode {
    const navigate = useNavigate();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [selected, setSelected] = useState('');
    const [picked, setPicked] = useState<JobMatch | null>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    const handedOff = useRef(false);
    const apple = useSyncExternalStore(subscribe, isApple, () => true);
    const { data: found, isPending, isError } = useQuery({ ...searchQuery(query), enabled: open });
    const focusTrigger = (event: Event) => {
        event.preventDefault();
        trigger.current?.focus({ preventScroll: true });
    };
    function toggle(next: boolean): void {
        if (next) {
            handedOff.current = false;
            setQuery('');
            setSelected('');
        }
        setOpen(next);
    }
    useEffect(() => {
        const shortcut = (event: KeyboardEvent) => {
            if (event.repeat || event.isComposing || event.altKey || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') {
                return;
            }
            event.preventDefault();
            toggle(!open);
        };
        window.addEventListener('keydown', shortcut);
        return () => window.removeEventListener('keydown', shortcut);
    }, [open]);
    function openJob(match: JobMatch): void {
        handedOff.current = true;
        setOpen(false);
        setPicked(match);
    }
    function filterHistory(filter: Filter): void {
        setOpen(false);
        onFilter();
        navigate({ to: '/', search: { ...filter, view: 'jobs' }, hash: 'history' });
    }
    return (
        <>
            <Button
                ref={trigger}
                variant="outline"
                aria-keyshortcuts="Meta+K Control+K"
                className="min-h-10 border-white/25 bg-white/5 text-white hover:bg-white/15 hover:text-white"
                onClick={() => toggle(true)}
            >
                <Icon name="search" size={14} />
                Search jobs
                <kbd aria-hidden="true" className="rounded border border-white/25 px-1.5 font-sans text-xs text-white/70">
                    {apple ? '⌘K' : 'Ctrl K'}
                </kbd>
            </Button>
            <CommandDialog
                open={open}
                onOpenChange={toggle}
                title="Search jobs"
                commandProps={{ shouldFilter: false, value: selected, onValueChange: setSelected, label: 'Search jobs' }}
                contentProps={{
                    className: 'overflow-hidden p-0 gap-0 sm:max-w-2xl',
                    onCloseAutoFocus: (event) => {
                        if (handedOff.current) {
                            event.preventDefault();
                            return;
                        }
                        focusTrigger(event);
                    },
                }}
            >
                <CommandInput
                    value={query}
                    onValueChange={(value) => {
                        setQuery(value);
                        setSelected('');
                    }}
                    placeholder="Branch, #PR, repository, job or commit…"
                    maxLength={searchSchema.shape.query.maxLength!}
                />
                <CommandList className="max-h-[min(24rem,60dvh)]">
                    {isPending && <CommandLoading label="Searching…">Searching…</CommandLoading>}
                    {isError && (
                        <p role="alert" className="text-destructive py-6 text-center text-sm">
                            Search failed. Try again.
                        </p>
                    )}
                    {found && <CommandEmpty>No jobs match</CommandEmpty>}
                    {found && found.pullRequests.length > 0 && (
                        <CommandGroup heading="Pull requests">
                            {found.pullRequests.map(({ key, repository, branch, pullRequest, count, failed }) => (
                                <div key={key}>
                                    <CommandItem
                                        value={`pr:${key}`}
                                        className={item}
                                        onSelect={() => filterHistory({ repo: repository, pr: pullRequest!.number })}
                                    >
                                        <span className="font-medium wrap-anywhere">
                                            #{pullRequest!.number} {pullRequest!.title}
                                        </span>
                                        <span className={detail}>
                                            {quantity(count, 'job')} · {failed} failed
                                        </span>
                                    </CommandItem>
                                    <p className={cn(detail, 'flex flex-wrap items-center gap-x-1.5 px-2 pb-2')}>
                                        <PullRequestLink repository={repository} number={pullRequest!.number} /> ·{' '}
                                        <RepositoryLink repository={repository} /> · <BranchLink repository={repository} branch={branch} />
                                    </p>
                                </div>
                            ))}
                        </CommandGroup>
                    )}
                    {found && found.branches.length > 0 && (
                        <CommandGroup heading="Branches">
                            {found.branches.map(({ key, repository, branch, count, last }) => (
                                <div key={key}>
                                    <CommandItem
                                        value={`branch:${key}`}
                                        className={item}
                                        onSelect={() => filterHistory({ repo: repository, branch })}
                                    >
                                        <span className="font-medium wrap-anywhere">{branch}</span>
                                        <span className={detail}>
                                            {quantity(count, 'job')} · last: {last}
                                        </span>
                                    </CommandItem>
                                    <p className={cn(detail, 'flex flex-wrap items-center gap-x-1.5 px-2 pb-2')}>
                                        <RepositoryLink repository={repository} /> · <BranchLink repository={repository} branch={branch} />
                                    </p>
                                </div>
                            ))}
                        </CommandGroup>
                    )}
                    {found && found.jobs.length > 0 && (
                        <CommandGroup heading="Jobs">
                            {found.jobs.map((match) => (
                                <div key={match.job.id}>
                                    <CommandItem value={`job:${match.job.id}`} className={item} onSelect={() => openJob(match)}>
                                        <span className="flex flex-wrap items-center gap-2">
                                            <span className="font-medium">{match.job.name}</span>
                                            <JobBadge result={match.result} />
                                        </span>
                                        <span className={detail}>
                                            {shortDate(match.job.createdAt)} {clock(match.job.createdAt)}
                                        </span>
                                    </CommandItem>
                                    <p className={cn(detail, 'flex flex-wrap items-center gap-x-1.5 px-2 pb-2')}>
                                        <RepositoryLink repository={match.job.repository} /> ·{' '}
                                        <BranchLink repository={match.job.repository} branch={match.job.branch} /> ·{' '}
                                        <CommitLink repository={match.job.repository} sha={match.job.headSha} />
                                    </p>
                                </div>
                            ))}
                        </CommandGroup>
                    )}
                </CommandList>
                <div className="text-muted-foreground flex items-center justify-between gap-3 border-t px-3 py-1.5 text-xs">
                    <span>↑ ↓ to move · Enter to open</span>
                    <DialogClose asChild>
                        <Button variant="ghost" className="min-h-10">
                            Close <kbd className="font-sans">Esc</kbd>
                        </Button>
                    </DialogClose>
                </div>
            </CommandDialog>
            {picked && (
                <JobDialog
                    key={picked.job.id}
                    job={picked.job}
                    pullRequest={picked.pullRequest}
                    launch={picked.launch}
                    snapshotAt={snapshotAt}
                    open
                    onOpenChange={(next) => !next && setPicked(null)}
                    onCloseAutoFocus={focusTrigger}
                />
            )}
        </>
    );
}
