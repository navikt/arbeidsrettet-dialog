import { describe, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import React from 'react';
import { setupIntegrationTest } from '../../test/integrationTestSetup';
import { useFnrStore } from '../../fnrStore';

const fnr = '0123456789';
const { App: IntegrationTestApp, worker } = setupIntegrationTest(fnr, ['/303']);

describe('DialogTrad', () => {
    beforeAll(() => worker.listen({ onUnhandledFrame: 'error' }));
    beforeEach(() => useFnrStore.getState().setFnr(fnr));
    afterAll(() => worker.close());
    afterEach(() => {
        cleanup();
        useFnrStore.getState().setFnr(undefined);
        worker.resetHandlers();
    });

    it('should display dialog-state from backend', async () => {
        const { getByLabelText, getByText } = render(<IntegrationTestApp />);
        await waitFor(() => getByLabelText('Meldinger'), { timeout: 10000 });
        await waitFor(() => getByLabelText('Skriv om arbeid og oppfølging', { selector: 'textarea' }));
        getByText('Jobb jeg har nå: LALALA');
        getByText('Er du fornøyd med oppgfølgingen?');
        getByText('Sånn passe.');
    });
});
