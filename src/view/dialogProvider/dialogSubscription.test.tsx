import { DialogApi } from '../../api/UseApiBasePath';
import * as errorCapture from '../../utils/errorCapture';
import { useDialogStore } from './dialogStore';

vi.unmock(import('../../api/nyDialogWs'));

describe('Dialog polling lifecycle', () => {
    class TestSocket {
        static OPEN = 1;
        readyState = TestSocket.OPEN;
        onclose: (() => void) | null = null;
        onmessage: ((event: { data: string }) => void) | null = null;
        send = vi.fn();
        close = vi.fn(() => this.onclose?.());
    }

    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        useDialogStore.getState().stopDialogPolling();
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('keeps the existing interval when configured again for the logged-in user', async () => {
        const request = vi.fn().mockImplementation(() => Promise.resolve(Response.json({})));
        vi.stubGlobal('fetch', request);
        const { subscribeToMessages } = useDialogStore.getState();
        const config = { fnr: undefined, erBruker: true, useWebsockets: false };

        subscribeToMessages(config);
        await vi.advanceTimersByTimeAsync(5000);
        subscribeToMessages(config);
        await vi.advanceTimersByTimeAsync(5000);
        expect(request).toHaveBeenCalledOnce();
        expect(request).toHaveBeenCalledWith(
            DialogApi.sistOppdatert,
            expect.objectContaining({ body: undefined }),
        );
    });

    it('subscribes and refreshes the external dialog without sending a fødselsnummer', async () => {
        const socket = new TestSocket();
        const connect = vi.fn(function () { return socket; });
        const request = vi.fn<typeof fetch>()
            .mockResolvedValueOnce(new Response('bruker ticket'))
            .mockResolvedValueOnce(Response.json({ data: { dialoger: [], kladder: [] } }));
        vi.stubGlobal('WebSocket', Object.assign(connect, { OPEN: TestSocket.OPEN }));
        vi.stubGlobal('fetch', request);

        const options = { fnr: undefined, erBruker: true, useWebsockets: true };
        useDialogStore.getState().subscribeToMessages(options);
        await vi.advanceTimersByTimeAsync(0);

        expect(request).toHaveBeenCalledWith(
            expect.stringMatching(/\/please\/ws-auth-ticket\/bruker$/),
            expect.objectContaining({ method: 'POST', body: undefined }),
        );
        expect(socket.send).toHaveBeenCalledWith('bruker ticket');
        socket.onmessage?.({ data: 'AUTHENTICATED' });
        socket.onmessage?.({ data: '"NY_DIALOGMELDING_FRA_BRUKER_TIL_NAV"' });
        expect(request).toHaveBeenCalledOnce();
        socket.onmessage?.({ data: '"NY_DIALOGMELDING_FRA_NAV_TIL_BRUKER"' });
        await vi.advanceTimersByTimeAsync(0);

        expect(request).toHaveBeenLastCalledWith(
            DialogApi.graphql,
            expect.objectContaining({ body: expect.stringContaining('"fnr":""') }),
        );
        useDialogStore.getState().subscribeToMessages({ ...options, useWebsockets: false });
        expect(socket.close).toHaveBeenCalledOnce();
    });

    it.each([
        {
            reason: 'HTTP 500',
            fail: () => Promise.resolve(new Response('response details that should not be logged', { status: 500 })),
        },
        {
            reason: 'TypeError',
            fail: () => Promise.reject(new TypeError('error details that should not be logged')),
        },
    ])('logs $reason and falls back without logging raw ticket errors', async ({ reason, fail }) => {
        const socket = new TestSocket();
        const reportWarning = vi.spyOn(errorCapture, 'captureMessage');
        vi.stubGlobal('WebSocket', function () { return socket; });
        const request = vi.fn<typeof fetch>()
            .mockImplementationOnce(fail)
            .mockResolvedValue(Response.json({}));
        vi.stubGlobal('fetch', request);

        useDialogStore.getState().subscribeToMessages({ fnr: undefined, erBruker: true, useWebsockets: true });
        await vi.advanceTimersByTimeAsync(10_000);

        expect(reportWarning).toHaveBeenCalledExactlyOnceWith(
            `Kunne ikke hente WebSocket-ticket for dialog (${reason}). Bruker HTTP-polling.`,
            'warning',
        );
        expect(socket.close).toHaveBeenCalledOnce();
        expect(request).toHaveBeenLastCalledWith(
            DialogApi.sistOppdatert,
            expect.objectContaining({ body: undefined }),
        );
        useDialogStore.getState().stopDialogPolling();
        await vi.advanceTimersByTimeAsync(10_000);
        expect(request).toHaveBeenCalledTimes(2);
    });

    it('reconnects with a fresh ticket if Please cannot consume the first ticket', async () => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        const firstSocket = new TestSocket();
        const nextSocket = new TestSocket();
        const connect = vi
            .fn(function () {
                return nextSocket;
            })
            .mockImplementationOnce(function () {
                return firstSocket;
            });
        const request = vi
            .fn<typeof fetch>()
            .mockResolvedValueOnce(new Response('first ticket'))
            .mockResolvedValueOnce(new Response('fresh ticket'));
        vi.stubGlobal('WebSocket', Object.assign(connect, { OPEN: TestSocket.OPEN }));
        vi.stubGlobal('fetch', request);

        useDialogStore.getState().subscribeToMessages({ fnr: undefined, erBruker: true, useWebsockets: true });
        await vi.advanceTimersByTimeAsync(0);
        expect(firstSocket.send).toHaveBeenCalledWith('first ticket');

        firstSocket.onmessage?.({ data: 'FAILED_TO_CONSUME_AUTH_TICKET' });
        expect(firstSocket.close).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(1000);

        expect(connect).toHaveBeenCalledTimes(2);
        expect(nextSocket.send).toHaveBeenCalledWith('fresh ticket');

        nextSocket.onmessage?.({ data: 'AUTHENTICATED' });
        await vi.advanceTimersByTimeAsync(0);
        expect(request).toHaveBeenCalledTimes(2);
    });

    it('falls back to HTTP polling when reconnect attempts are exhausted', async () => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        const firstSocket = new TestSocket();
        const connect = vi.fn(function (): TestSocket { throw new Error('Cannot connect'); })
            .mockImplementationOnce(function () { return firstSocket; });
        const request = vi.fn<typeof fetch>()
            .mockResolvedValueOnce(new Response('ticket'))
            .mockResolvedValue(Response.json({}));
        vi.stubGlobal('WebSocket', Object.assign(connect, { OPEN: TestSocket.OPEN }));
        vi.stubGlobal('fetch', request);

        useDialogStore.getState().subscribeToMessages({ fnr: undefined, erBruker: true, useWebsockets: true });
        firstSocket.onclose?.();
        await vi.advanceTimersByTimeAsync(65_000);

        expect(connect).toHaveBeenCalledTimes(11);
        expect(request).toHaveBeenLastCalledWith(
            DialogApi.sistOppdatert,
            expect.objectContaining({ body: undefined }),
        );
    });

    it('cancels the old reconnect and ignores its late ticket when the FNR changes', async () => {
        vi.spyOn(Math, 'random').mockReturnValue(0.999999);
        const oldConnection = new TestSocket();
        const newConnection = new TestSocket();
        const connect = vi
            .fn(function () {
                return new TestSocket();
            })
            .mockImplementationOnce(function () {
                return oldConnection;
            })
            .mockImplementationOnce(function () {
                return newConnection;
            });
        const oldTicket = Promise.withResolvers<Response>();
        const request = vi
            .fn<typeof fetch>()
            .mockReturnValueOnce(oldTicket.promise)
            .mockResolvedValueOnce(new Response('new ticket'));
        vi.stubGlobal('WebSocket', Object.assign(connect, { OPEN: TestSocket.OPEN }));
        vi.stubGlobal('fetch', request);
        const { subscribeToMessages } = useDialogStore.getState();
        const config = { fnr: 'first', erBruker: false, useWebsockets: true };

        subscribeToMessages(config);
        subscribeToMessages(config);
        expect(connect).toHaveBeenCalledOnce();
        oldConnection.onclose?.();
        expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true);
        subscribeToMessages({ ...config, fnr: 'second' });

        oldTicket.resolve(new Response('old ticket'));
        await vi.advanceTimersByTimeAsync(4000);
        expect(connect).toHaveBeenCalledTimes(2);
        expect(oldConnection.send).not.toHaveBeenCalled();
        expect(newConnection.send.mock.calls).toEqual([['new ticket']]);

        subscribeToMessages({ ...config, fnr: 'second', useWebsockets: false });
        expect(newConnection.close).not.toHaveBeenCalled();
        expect(request).toHaveBeenLastCalledWith('/please/ws-auth-ticket', expect.objectContaining({
            body: JSON.stringify({ subscriptionKey: 'second', events: ['NY_DIALOGMELDING_FRA_BRUKER_TIL_NAV'] }),
        }));
        subscribeToMessages({ ...config, fnr: undefined });
        expect(newConnection.close).toHaveBeenCalledOnce();
    });

    it('aborts the closed socket’s ticket request before reconnecting to the same FNR', async () => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        const closedSocket = new TestSocket();
        const reconnectedSocket = new TestSocket();
        const connect = vi
            .fn(function () {
                return reconnectedSocket;
            })
            .mockImplementationOnce(function () {
                return closedSocket;
            });
        const lateTicket = Promise.withResolvers<Response>();
        const request = vi
            .fn<typeof fetch>()
            .mockReturnValueOnce(lateTicket.promise)
            .mockResolvedValueOnce(new Response('fresh ticket'));
        vi.stubGlobal('WebSocket', Object.assign(connect, { OPEN: TestSocket.OPEN }));
        vi.stubGlobal('fetch', request);

        useDialogStore.getState().subscribeToMessages({ fnr: 'first', erBruker: false, useWebsockets: true });
        closedSocket.onclose?.();
        expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true);

        await vi.advanceTimersByTimeAsync(1000);
        lateTicket.resolve(new Response('stale ticket'));
        await vi.advanceTimersByTimeAsync(0);

        expect(closedSocket.send).not.toHaveBeenCalled();
        expect(reconnectedSocket.send.mock.calls).toEqual([['fresh ticket']]);
    });

    it('adds jitter to each retry and increases the base delay after a failed reconnect', async () => {
        vi.spyOn(Math, 'random').mockReturnValueOnce(0.999999).mockReturnValueOnce(0);
        const sockets = [new TestSocket(), new TestSocket(), new TestSocket()];
        const connect = vi.fn(function (): TestSocket {
            return sockets[connect.mock.calls.length - 1];
        });
        vi.stubGlobal('WebSocket', Object.assign(connect, { OPEN: TestSocket.OPEN }));
        vi.stubGlobal(
            'fetch',
            vi.fn().mockImplementation(() => Promise.resolve(new Response('ticket'))),
        );

        useDialogStore.getState().subscribeToMessages({ fnr: 'first', erBruker: false, useWebsockets: true });

        sockets[0].onclose?.();
        await vi.advanceTimersByTimeAsync(3999);
        expect(connect).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        expect(connect).toHaveBeenCalledTimes(2);

        sockets[1].onclose?.();
        await vi.advanceTimersByTimeAsync(1999);
        expect(connect).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(1);
        expect(connect).toHaveBeenCalledTimes(3);
    });
});
