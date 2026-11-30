import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
    root: 'preview',
    base: './',
    publicDir: 'assets',
    plugins: [react(), tailwindcss()],
    server: { host: '127.0.0.1' },
    build: {
        outDir: '../node_modules/.cache/dashboard-preview-site',
        emptyOutDir: true,
    },
});
