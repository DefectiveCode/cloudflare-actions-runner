import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
    plugins: [cloudflare({ viteEnvironment: { name: 'ssr' } }), tanstackStart({ srcDirectory: 'app' }), tailwindcss(), viteReact()],
    resolve: { alias: { '~': `${import.meta.dirname}/app` } },
    server: { host: '127.0.0.1' },
    preview: { host: '127.0.0.1', port: 48174, strictPort: true, allowedHosts: ['coreys-macbook-pro.tail4f8f0c.ts.net'] },
});
