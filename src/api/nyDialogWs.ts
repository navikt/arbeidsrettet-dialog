import { v4 as uuidv4 } from 'uuid';
import { captureMaybeError } from '../utils/errorCapture';
import { fetchProtected } from '../utils/Fetch';
import { sessionStore } from '../utils/sessionStore';

const PLEASE_URL = (import.meta.env.VITE_PLEASE_API_URL || '').replace('https://', '');
const ticketUrl = `/please/ws-auth-ticket`;
const socketUrl = `ws://${PLEASE_URL}/ws`;

enum EventTypes {
    NY_MELDING = 'NY_DIALOGMELDING_FRA_BRUKER_TIL_NAV',
}

enum ReadyState {
    CONNECTING = 0,
    OPEN = 1,
    CLOSING = 2,
    CLOSED = 3,
}

export enum EventType {
    NY_DIALOGMELDING_FRA_BRUKER_TIL_NAV = 'NY_DIALOGMELDING_FRA_BRUKER_TIL_NAV',
    NY_DIALOGMELDING_FRA_NAV_TIL_BRUKER = 'NY_DIALOGMELDING_FRA_NAV_TIL_BRUKER',
}

interface SubscriptionPayload {
    subscriptionKey: string;
    events: EventType[];
}

let socketSingleton: WebSocket | undefined = undefined;
let ticketSingleton: { ticket: string; fnr: string } | undefined;
let reconnectTimeout: ReturnType<typeof setTimeout> | undefined;

const handleMessage = (callback: () => void, body: SubscriptionPayload) => (event: MessageEvent) => {
    if (event.data === 'AUTHENTICATED') return;
    if (event.data === 'INVALID_TOKEN' && socketSingleton) {
        ticketSingleton = undefined;
        void getTicketAndAuthenticate(socketSingleton, body);
        return;
    }
    const message = JSON.parse(event.data);
    if (message !== EventTypes.NY_MELDING) return;
    console.log('Received event', message);
    callback();
};

const maxRetries = 10;
let retries = 0;
const handleClose = (socket: WebSocket, callback: () => void, body: SubscriptionPayload) => () => {
    if (sessionStore.getState().isSessionExpired || socket !== socketSingleton || retries >= maxRetries) return;
    retries++;
    reconnectTimeout = setTimeout(() => {
        reconnectTimeout = undefined;
        if (sessionStore.getState().isSessionExpired || socket !== socketSingleton) return;
        void getTicketAndAuthenticate(reconnectWebsocket(callback, body), body);
    }, 1000);
};

const sendTicketWhenOpen = (socket: WebSocket, ticket: string) => {
    const sendTicket = () => {
        if (socket === socketSingleton && !sessionStore.getState().isSessionExpired) socket.send(ticket);
    };
    if (socket?.readyState === ReadyState.OPEN) {
        console.log('Websocket already open - sending auth');
        sendTicket();
    } else {
        console.log('Websocket was opened - sending auth');
        socket.onopen = sendTicket;
    }
};

const getTicket = (body: SubscriptionPayload): Promise<string> => {
    if (ticketSingleton && ticketSingleton.fnr === body.subscriptionKey) return Promise.resolve(ticketSingleton.ticket);
    return fetchProtected(
        ticketUrl,
        {
            body: JSON.stringify(body),
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Nav-Consumer-Id': 'arbeidsrettet-dialog',
                'Nav-Call-Id': uuidv4(),
            },
        },
        (response) => response.text(),
    );
};

const getTicketAndAuthenticate = async (socket: WebSocket, body: SubscriptionPayload) => {
    try {
        const ticket = await getTicket(body);
        if (socket !== socketSingleton || sessionStore.getState().isSessionExpired) return;
        ticketSingleton = { ticket, fnr: body.subscriptionKey };
        sendTicketWhenOpen(socket, ticket);
    } catch (error) {
        captureMaybeError('Failed to fetch ticket for websocket', error);
    }
};

const reconnectWebsocket = (callback: () => void, body: SubscriptionPayload) => {
    const socket = new WebSocket(socketUrl);
    socketSingleton = socket;
    socketSingleton.onmessage = handleMessage(callback, body);
    socketSingleton.onclose = handleClose(socket, callback, body);
    return socket;
};

export const listenForNyDialogEvents = (callback: () => void, fnr: string | undefined, events: EventType[]) => {
    // Start with only internal
    if (!fnr || sessionStore.getState().isSessionExpired) return () => {};
    const body = { subscriptionKey: fnr, events };
    const currentReadyState = socketSingleton?.readyState;
    if (
        socketSingleton === undefined ||
        ![ReadyState.OPEN, ReadyState.CONNECTING].includes(socketSingleton.readyState)
    ) {
        closeWebsocket();
        void getTicketAndAuthenticate(reconnectWebsocket(callback, body), body);
    } else {
        console.log('Socket looks good, keep going');
    }
    return closeWebsocket;
};

export const closeWebsocket = () => {
    clearTimeout(reconnectTimeout);
    reconnectTimeout = undefined;
    const socket = socketSingleton;
    socketSingleton = undefined;
    ticketSingleton = undefined;
    retries = 0;
    if (socket) {
        socket.onopen = socket.onmessage = socket.onclose = null;
        socket.close();
    }
};

sessionStore.subscribe(({ isSessionExpired }) => {
    if (isSessionExpired) closeWebsocket();
});
