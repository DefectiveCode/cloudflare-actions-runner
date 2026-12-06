import type { CSSProperties, ReactNode } from 'react';
import { Toaster as SonnerToaster } from 'sonner';

const tokens = {
    '--normal-bg': 'var(--card)',
    '--normal-text': 'var(--card-foreground)',
    '--normal-border': 'var(--border)',
    '--success-bg': 'var(--success-surface)',
    '--success-text': 'var(--success)',
    '--success-border': 'var(--border)',
    '--error-bg': 'var(--danger-surface)',
    '--error-text': 'var(--destructive)',
    '--error-border': 'var(--border)',
    '--border-radius': '0.75rem',
} as CSSProperties;

export function Toaster(): ReactNode {
    return (
        <SonnerToaster
            position="bottom-right"
            richColors
            closeButton
            theme="light"
            style={tokens}
            toastOptions={{ className: 'font-sans text-sm' }}
        />
    );
}
