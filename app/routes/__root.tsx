import type { ReactNode } from 'react';
import { createRootRouteWithContext, HeadContent, Outlet, Scripts } from '@tanstack/react-router';
import type { QueryClient } from '@tanstack/react-query';
import { TooltipProvider } from '~/components/ui/tooltip';
import { productName } from '~/lib/brand';
import { themeScript } from '~/lib/theme';
import appCss from '~/styles/app.css?url';

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
    component: RootComponent,
    notFoundComponent: () => <p className="frame py-10">Page not found.</p>,
    head: () => ({
        meta: [
            { charSet: 'utf-8' },
            { title: productName },
            { name: 'viewport', content: 'width=device-width, initial-scale=1' },
            { name: 'robots', content: 'noindex, nofollow' },
            { name: 'theme-color', content: '#ffffff' },
        ],
        links: [
            { rel: 'stylesheet', href: appCss },
            { rel: 'icon', href: '/favicon.ico', sizes: 'any' },
            { rel: 'icon', type: 'image/png', sizes: '32x32', href: '/favicon-32x32.png' },
            { rel: 'icon', type: 'image/png', sizes: '16x16', href: '/favicon-16x16.png' },
            { rel: 'apple-touch-icon', sizes: '180x180', href: '/defective-code-mark.png' },
        ],
    }),
});

function RootComponent(): ReactNode {
    return (
        <html lang="en" suppressHydrationWarning>
            <head>
                <HeadContent />
                <script suppressHydrationWarning dangerouslySetInnerHTML={{ __html: themeScript }} />
            </head>
            <body>
                <TooltipProvider>
                    <Outlet />
                </TooltipProvider>
                <Scripts />
            </body>
        </html>
    );
}
