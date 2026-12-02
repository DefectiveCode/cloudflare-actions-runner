import type { ReactNode } from 'react';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';

export function External({ href, children }: { href: string; children: ReactNode }): ReactNode {
    return (
        <Button asChild variant="link" className="h-auto min-h-11 px-0 whitespace-normal has-[>svg]:px-0">
            <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
                <Icon name="arrow-up-right-from-square" size={12} />
            </a>
        </Button>
    );
}
