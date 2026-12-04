import type { ReactNode } from 'react';
import { Icon } from '~/components/ui/icon';

export function Person({ name, image, detail }: { name: string; image: string | null; detail?: string }): ReactNode {
    return (
        <div className="flex items-center gap-2.5">
            {image ? <img src={image} alt="" width={28} height={28} className="size-7 rounded-full" /> : <Icon name="circle-user" size={28} />}
            <div>
                <p className="font-medium">{name}</p>
                {detail && <p className="text-muted-foreground font-mono text-xs">{detail}</p>}
            </div>
        </div>
    );
}
