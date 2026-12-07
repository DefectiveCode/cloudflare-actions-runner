import type { ComponentProps, ReactNode } from 'react';
import { cn } from '~/lib/utils';

const tableInset =
    'px-4 sm:px-5 [&_[data-slot=table-container]_:is(th,td):first-child]:ps-0 [&_[data-slot=table-container]_:is(th,td):last-child]:pe-0 [&_[data-slot=table-container]:last-child_tr:last-child>td]:pb-0';

function Card({ className, ...props }: ComponentProps<'div'>): ReactNode {
    return <div data-slot="card" className={cn('bg-card text-card-foreground flex flex-col gap-4 rounded-xl border py-5', className)} {...props} />;
}
function CardHeader({ className, ...props }: ComponentProps<'div'>): ReactNode {
    return (
        <div
            data-slot="card-header"
            className={cn(
                '@container/card-header grid auto-rows-min grid-rows-[auto_auto] items-start gap-2 px-4 sm:px-5 has-data-[slot=card-action]:grid-cols-[1fr_auto] [.border-b]:pb-4',
                className
            )}
            {...props}
        />
    );
}
function CardTitle({ className, ...props }: ComponentProps<'div'>): ReactNode {
    return <div data-slot="card-title" className={cn('leading-none font-semibold', className)} {...props} />;
}
function CardDescription({ className, ...props }: ComponentProps<'div'>): ReactNode {
    return <div data-slot="card-description" className={cn('text-muted-foreground text-sm', className)} {...props} />;
}
function CardAction({ className, ...props }: ComponentProps<'div'>): ReactNode {
    return <div data-slot="card-action" className={cn('col-start-2 row-span-2 row-start-1 self-start justify-self-end', className)} {...props} />;
}
function CardContent({ className, ...props }: ComponentProps<'div'>): ReactNode {
    return <div data-slot="card-content" className={cn(tableInset, className)} {...props} />;
}
function CardFooter({ className, ...props }: ComponentProps<'div'>): ReactNode {
    return <div data-slot="card-footer" className={cn('flex items-center px-4 sm:px-5 [.border-t]:pt-4', className)} {...props} />;
}
export { Card, CardTitle, CardHeader, CardFooter, CardAction, CardContent, CardDescription };
