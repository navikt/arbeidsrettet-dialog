import { setupWorker } from 'msw/browser';
import React from 'react';
import { createRoot } from 'react-dom/client';

import DemoBanner from './demo/DemoBanner';
import { handlers } from './handlers';
import { opprettDialogEtterRender } from './Dialog';
import { injectDecoratorClientSide } from '@navikt/nav-dekoratoren-moduler';

const worker = setupWorker(...(handlers as any));
opprettDialogEtterRender();

const ignoredFileExtensions = ['.ts', '.js', '.tsx', '.jsx', 'css', 'svg', 'png', '.less', 'woff2'];
export default () =>
    worker
        .start({
            serviceWorker: {
                url: `${import.meta.env.BASE_URL}mockServiceWorker.js`,
            },
            onUnhandledFrame: ({ frame, defaults }) => {
                if (frame.protocol === 'http') {
                    const { request } = frame.data as { request: Request };
                    const hostBlacklist = ['nav.psplugin.com'];
                    const ignore =
                        hostBlacklist.some((route) => request.url.includes(route)) ||
                        ignoredFileExtensions.some((fileExtension) =>
                            request.url.split('?')[0].endsWith(fileExtension),
                        );

                    if (ignore) {
                        return;
                    }
                }

                defaults.warn();
            },
        })
        .then(() => {
            const elem = document.createElement('div');
            document.body.appendChild(elem);
            createRoot(elem).render(<DemoBanner />);
        });

injectDecoratorClientSide({
    env: 'dev',
    params: {
        chatbot: false,
        simple: false,
        teamName: 'dab',
    },
});
