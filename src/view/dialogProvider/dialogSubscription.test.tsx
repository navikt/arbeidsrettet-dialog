import { useDialogStore } from './dialogStore';

describe('Dialog polling lifecycle', () => {
    class TestSocket {
        static OPEN = 1;
        readyState = TestSocket.OPEN;
        onclose: (() => void) | null = null;
        send = vi.fn();
        close = vi.fn(() => this.onclose?.());
    }

    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        useDialogStore.getState().stopPolling();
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
