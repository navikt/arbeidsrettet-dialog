/// <reference types="vitest" />
// import { visualizer } from 'rollup-plugin-visualizer';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import svgr from 'vite-plugin-svgr';
import tailwindcss from '@tailwindcss/vite';
import { execSync } from 'child_process';

export default defineConfig(({ command, mode }) => {
    const clusterByMode = {
        'dev-ekstern': 'dev-gcp',
        'prod-ekstern': 'prod-gcp',
    };
    const cluster = command === 'build' ? clusterByMode[mode] : undefined;
    const release = process.env.GITHUB_SHA ?? execSync('git rev-parse HEAD').toString().trim();

    return {
        appType: 'spa',
        define: {
            'process.env.NAIS_CLUSTER_NAME': JSON.stringify(cluster) ?? 'undefined',
            'process.env.GITHUB_SHA': JSON.stringify(release),
        },
        build: {
            sourcemap: true,
            manifest: 'asset-manifest.json',
            outDir: 'build',
        },
        plugins: [
            react({
                babel: {
                    babelrc: true,
                },
            }),
            svgr(),
            tailwindcss(),
            // visualizer({
            //     filename: 'bundle-stats.html'
            // })
        ],
        server: {
            port: 3000,
        },
        test: {
            environment: 'jsdom',
            include: ['**/*.test.ts', '**/*.test.tsx'],
            globals: true,
            setupFiles: ['./src/test/setup.tsx'],
            coverage: {
                provider: 'v8',
                include: ['src'],
                exclude: [
                    'src/mock',
                    'src/stories',
                    'src/**.test.ts',
                    'src/**/**.test.tsx',
                    'src/global.d.ts',
                    'src/polyfill.ts',
                ],
            },
        },
    };
});
