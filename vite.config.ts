import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';
import { githubSlug } from './app/lib/product';

const remote = () => {
    try {
        return execSync('git config --get remote.origin.url', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
        return '';
    }
};

export default defineConfig({
    define: { __SOURCE_REPOSITORY__: JSON.stringify(githubSlug(remote()) ?? '') },
    plugins: [cloudflare({ viteEnvironment: { name: 'ssr' } }), tanstackStart({ srcDirectory: 'app' }), tailwindcss(), viteReact()],
    resolve: { alias: { '~': `${import.meta.dirname}/app` } },
    server: { host: '127.0.0.1' },
    preview: { host: '127.0.0.1', port: 48174, strictPort: true, allowedHosts: ['coreys-macbook-pro.tail4f8f0c.ts.net'] },
});
