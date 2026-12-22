import { afterEach, describe, expect, test, vi } from 'vitest';
import { hentAktiviteterGraphql } from '../api/aktivitetsplanGraphql';
import { Status } from '../api/typer';
import { useFnrStore } from '../fnrStore';
import { captureMaybeError } from '../utils/errorCapture';
import { fetchData } from '../utils/Fetch';
import {
    ForbiddenError,
    RequestAbortedByExpiredSessionError,
    RequestBlockedByExpiredSessionError,
    UnautorizedError,
} from '../utils/fetchErrors';
import { sessionStore } from '../utils/sessionStore';
import { useDialogStore } from '../view/dialogProvider/dialogStore';

vi.unmock(import('../api/nyDialogWs'));

describe('Protected requests', () => {
    afterEach(() => {
        useDialogStore.getState().stopDialogPolling();
        useFnrStore.getState().setFnr(undefined);
        sessionStore.setState({ isSessionExpired: false, requestAbortController: new AbortController() });
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    test('a person switch aborts both dialog loads without exposing stale data or errors', async () => {
        const firstResponse = Promise.withResolvers<Response>();
        const fetch = vi
            .fn<typeof globalThis.fetch>()
            .mockImplementationOnce(() => firstResponse.promise)
            .mockImplementationOnce((_, config) => {
                return new Promise((_, reject) => {
                    config?.signal?.addEventListener('abort', () => reject(config.signal?.reason), { once: true });
                });
            });
        vi.stubGlobal('fetch', fetch);

        const { setFnr } = useFnrStore.getState();
        const { hentVeilarbdialogData, silentlyHentDialoger } = useDialogStore.getState();
        const kladd = { dialogId: 'dialog', aktivitetId: null, overskrift: null, tekst: 'kladd' };
        setFnr('person-a');
        useDialogStore.setState({ kladder: [kladd] });
        const oldRefresh = silentlyHentDialoger('person-a');
        const oldLoad = hentVeilarbdialogData('person-a');

        setFnr('person-b');
        await oldLoad;
        await silentlyHentDialoger('person-a');
        expect(fetch).toHaveBeenCalledTimes(2);
        expect(fetch.mock.calls.map(([, config]) => config?.signal?.aborted)).toEqual([true, true]);
        expect(useDialogStore.getState()).toMatchObject({
            status: Status.INITIAL,
            error: undefined,
            kladder: [],
        });

        setFnr('person-a');
        fetch.mockResolvedValueOnce(Response.json({ data: { dialoger: [], kladder: [] } }));
        await silentlyHentDialoger('person-a');
        firstResponse.resolve(Response.json({ data: { dialoger: [], kladder: [kladd] } }));
        await oldRefresh;

        expect(useDialogStore.getState()).toMatchObject({ status: Status.OK, error: undefined, kladder: [] });
    });

    test('a GraphQL 401 blocks later requests and logs each blocked attempt without request data', async () => {
        const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 401 }));
        const captureMessage = vi.fn();
        vi.stubGlobal('fetch', fetch);
        vi.stubGlobal('captureMessage', captureMessage);

        await expect(hentAktiviteterGraphql(undefined)).rejects.toBeInstanceOf(UnautorizedError);
        expect(captureMessage).not.toHaveBeenCalled();
        for (const method of ['GET', 'POST']) {
            await expect(fetchData('/protected', { method })).rejects.toBeInstanceOf(
                RequestBlockedByExpiredSessionError,
            );
        }
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(captureMessage.mock.calls).toEqual([
            ['protected_request_blocked_after_401', 'warning'],
            ['protected_request_blocked_after_401', 'warning'],
        ]);
    });

    test('a 403 leaves requests enabled, but a 401 aborts and discards an in-flight response', async () => {
        const delayedBody = Promise.withResolvers<string>();
        const response = new Response();
        const json = vi.spyOn(response, 'json').mockReturnValue(delayedBody.promise);
        const fetch = vi
            .fn<typeof globalThis.fetch>()
            .mockResolvedValueOnce(new Response(null, { status: 403 }))
            .mockResolvedValueOnce(response)
            .mockResolvedValueOnce(new Response(null, { status: 401 }));
        vi.stubGlobal('fetch', fetch);

        await expect(fetchData('/forbidden')).rejects.toBeInstanceOf(ForbiddenError);
        const pending = fetchData('/slow');
        await vi.waitFor(() => expect(json).toHaveBeenCalledOnce());
        await expect(fetchData('/unauthorized')).rejects.toBeInstanceOf(UnautorizedError);
        const sharedSignal = fetch.mock.calls[1][1]?.signal;
        expect(fetch.mock.calls[2][1]?.signal).toBe(sharedSignal);
        expect(sharedSignal?.aborted).toBe(true);

        delayedBody.resolve('stale data');
        await expect(pending).rejects.toBeInstanceOf(RequestAbortedByExpiredSessionError);
    });

    test('reports the original HTTP error with operation context and response status', () => {
        const reportError = vi.fn();
        vi.stubGlobal('captureException', reportError);
        const error = new ForbiddenError(new Response(null, { status: 403 }));

        captureMaybeError('Could not load dialogs', error);

        expect(reportError).toHaveBeenCalledExactlyOnceWith(error, {
            context: { errorMessage: 'Could not load dialogs', httpStatus: 403 },
        });
        expect(reportError.mock.calls[0][0]).toBe(error);
        expect(error.message).toBe('Forbidden');
    });

    test('reports the original non-HTTP error with operation context only', () => {
        const reportError = vi.fn();
        vi.stubGlobal('captureException', reportError);
        const error = new Error('Invalid response');

        captureMaybeError('Could not load dialogs', error);

        expect(reportError).toHaveBeenCalledExactlyOnceWith(error, {
            context: { errorMessage: 'Could not load dialogs' },
        });
        expect(reportError.mock.calls[0][0]).toBe(error);
    });

    test('only an abort caused by the session is mapped to the internal error and silenced', async () => {
        const abortError = new DOMException('Request aborted', 'AbortError');
        const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation((_, config) => {
            return new Promise((_, reject) => {
                config?.signal?.addEventListener('abort', () => reject(abortError), { once: true });
            });
        });
        const reportError = vi.fn();
        vi.stubGlobal('fetch', fetch);
        vi.stubGlobal('captureException', reportError);
        vi.stubGlobal('captureMessage', reportError);

        const caller = new AbortController();
        const callerRequest = fetchData('/caller', { signal: caller.signal }).catch((error) => error);
        const sessionRequest = fetchData('/session', { signal: new AbortController().signal }).catch((error) => error);
        caller.abort();
        expect(await callerRequest).toBe(abortError);
        captureMaybeError('Caller request failed', await callerRequest);
        expect(reportError).toHaveBeenCalledOnce();

        fetch.mockResolvedValueOnce(new Response(null, { status: 401 }));
        await expect(fetchData('/unauthorized')).rejects.toBeInstanceOf(UnautorizedError);
        expect(await sessionRequest).toBeInstanceOf(RequestAbortedByExpiredSessionError);
        captureMaybeError('Session request failed', await sessionRequest);
        expect(reportError).toHaveBeenCalledOnce();
    });

    test('a ticket 401 clears the active registration and closes the socket without reconnecting', async () => {
        vi.useFakeTimers();
        const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 401 }));
        vi.stubGlobal('fetch', fetch);
        const socket = { onclose: null as (() => void) | null, close: vi.fn(), readyState: WebSocket.CLOSED };
        const connect = vi.fn(function () {
            return socket;
        });
        vi.stubGlobal('WebSocket', connect);

        const dialogStore = useDialogStore.getState();
        dialogStore.subscribeToMessages({ fnr: 'test-user', useWebsockets: true, erBruker: false });
        await vi.advanceTimersByTimeAsync(0);

        expect(sessionStore.getState().isSessionExpired).toBe(true);
        expect(useDialogStore.getState().activePoll).toBeNull();
        expect(socket.close).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(20_000);
        expect(connect).toHaveBeenCalledOnce();
        expect(fetch).toHaveBeenCalledOnce();
    });
});
