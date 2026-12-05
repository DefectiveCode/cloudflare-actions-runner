import type { ReactNode } from 'react';
import { Icon } from '~/components/ui/icon';

export function Person({ name, image, detail }: { name: string; image: string | null; detail?: string }): ReactNode {
    return (
        <div className="flex min-w-0 items-center gap-2.5">
            {image ? (
                <img src={image} alt="" width={28} height={28} className="size-7 shrink-0 rounded-full" />
            ) : (
                <Icon name="circle-user" size={28} className="shrink-0" />
            )}
            <div className="min-w-0 wrap-anywhere">
                <p className="font-medium">{name}</p>
                {detail && <p className="text-muted-foreground font-mono text-xs">{detail}</p>}
            </div>
        </div>
    );
}
