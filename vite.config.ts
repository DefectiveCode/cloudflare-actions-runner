import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
    root: `${import.meta.dirname}/preview`,
    publicDir: `${import.meta.dirname}/preview/assets`,
    plugins: [tanstackStart(), tailwindcss(), viteReact()],
    resolve: { alias: { '~': `${import.meta.dirname}/preview/src` } },
    build: { outDir: `${import.meta.dirname}/node_modules/.cache/dashboard-preview-site`, emptyOutDir: true },
    server: { host: '127.0.0.1' },
    preview: { host: '127.0.0.1', port: 48174, strictPort: true, allowedHosts: ['coreys-macbook-pro.tail4f8f0c.ts.net'] },
});
