import type { ComponentProps, ReactNode } from 'react';
import { Collapsible as CollapsiblePrimitive } from 'radix-ui';

function Collapsible(props: ComponentProps<typeof CollapsiblePrimitive.Root>): ReactNode {
    return <CollapsiblePrimitive.Root data-slot="collapsible" {...props} />;
}

function CollapsibleTrigger(props: ComponentProps<typeof CollapsiblePrimitive.Trigger>): ReactNode {
    return <CollapsiblePrimitive.Trigger data-slot="collapsible-trigger" {...props} />;
}

function CollapsibleContent(props: ComponentProps<typeof CollapsiblePrimitive.Content>): ReactNode {
    return <CollapsiblePrimitive.Content data-slot="collapsible-content" {...props} />;
}

export { Collapsible, CollapsibleTrigger, CollapsibleContent };
