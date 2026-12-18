import { v4 as uuidv4 } from 'uuid';
import { Env, getEnv } from '../utils/envUtil';
import { captureMessage } from '../utils/errorCapture';
import { fetchProtected } from '../utils/Fetch';
import { apiBasePath } from './UseApiBasePath';

const pleaseHosts = {
    [Env.Local]: window.location.host,
    [Env.Dev]: 'please.ekstern.dev.nav.no',
    [Env.Prod]: 'please.nav.no',
};
const pleaseHost = (import.meta.env.VITE_PLEASE_API_URL || pleaseHosts[getEnv()])
    .replace(/^(https?|wss?):\/\//, '')
    .replace(/\/$/, '');
const ticketUrl = `/please/ws-auth-ticket`;
const socketUrl = `wss://${pleaseHost}/ws`;

export enum EventType {
    NY_DIALOGMELDING_FRA_BRUKER_TIL_NAV = 'NY_DIALOGMELDING_FRA_BRUKER_TIL_NAV',
    NY_DIALOGMELDING_FRA_NAV_TIL_BRUKER = 'NY_DIALOGMELDING_FRA_NAV_TIL_BRUKER',
}

export type DialogSubscription = { erBruker: true } | { erBruker: false; fnr: string };

const maxRetries = 10;
const getTicket = (options: DialogSubscription, event: EventType, signal: AbortSignal): Promise<string> => {
    return fetchProtected(
        options.erBruker ? `${apiBasePath}${ticketUrl}/bruker` : ticketUrl,
        {
            body: options.erBruker ? undefined : JSON.stringify({ subscriptionKey: options.fnr, events: [event] }),
            method: 'POST',
            signal,
            headers: {
                'Content-Type': 'application/json',
                'Nav-Consumer-Id': 'arbeidsrettet-dialog',
                'Nav-Call-Id': uuidv4(),
            },
        },
        (response) => response.text(),
    );
};


const maxDelayMs = 10 * 1000
const initialDelayMs = 1000
const delayStepMs = 1000
const reconnectTimeWithJitter = (retriesLeft: number) => {
    const attempt = maxRetries - retriesLeft
    /* Start with 1000ms and add 1000ms each attempt, max 10 seconds */
    const timeout = Math.min(maxDelayMs, initialDelayMs + (attempt * delayStepMs))
    /* Add jitter to spread load when pods shut down all connections, between 0 and 3000 milliseconds */
    const jitterMs = Math.floor(Math.random() * 31) * 100;
    return timeout + jitterMs
}

export const listenForNyDialogEvents = (callback: () => void, options: DialogSubscription, onUnavailable: () => void) => {
    const eventType = options.erBruker
        ? EventType.NY_DIALOGMELDING_FRA_NAV_TIL_BRUKER
        : EventType.NY_DIALOGMELDING_FRA_BRUKER_TIL_NAV;
    const eventMessage = JSON.stringify(eventType);
    const subscription = new AbortController();

    function unavailable(reason: string) {
        if (subscription.signal.aborted) return;
        captureMessage(reason, 'warning');
        subscription.abort();
        onUnavailable();
    }

    function scheduleReconnect(retriesLeft: number) {
        if (subscription.signal.aborted) return;
        if (retriesLeft === 0) {
            unavailable('WebSocket for dialog kunne ikke koble til på nytt. Bruker HTTP-polling.');
        } else {
            const timer = setTimeout(() => {
                subscription.signal.removeEventListener('abort', cancelReconnect);
                try {
                    connect(retriesLeft - 1);
                } catch {
                    scheduleReconnect(retriesLeft - 1);
                }
            }, reconnectTimeWithJitter(retriesLeft));
            const cancelReconnect = () => clearTimeout(timer);
            subscription.signal.addEventListener('abort', cancelReconnect, { once: true });
        }
    }

    function connect(retriesLeft: number) {
        const connection = new WebSocket(socketUrl);
        const lifetime = new AbortController();

        const disconnect = () => {
            clearTimeout(authTimeout);
            // End this connection's ticket request even when the subscription will reconnect.
            lifetime.abort();
            connection.onopen = connection.onmessage = connection.onclose = null;
            subscription.signal.removeEventListener('abort', stopConnection);
        };
        const stopConnection = () => {
            disconnect();
            connection.close();
        };
        subscription.signal.addEventListener('abort', stopConnection, { once: true });
        const retry = () => {
            stopConnection();
            scheduleReconnect(retriesLeft);
        };
        const authTimeout = setTimeout(retry, 10_000);

        const authenticate = async () => {
            try {
                const ticket = await getTicket(options, eventType, lifetime.signal);
                if (!lifetime.signal.aborted) {
                    if (connection.readyState === WebSocket.OPEN) connection.send(ticket);
                    else connection.onopen = () => connection.send(ticket);
                }
            } catch {
                if (!lifetime.signal.aborted) {
                    unavailable('Kunne ikke hente WebSocket-ticket for dialog. Bruker HTTP-polling.');
                }
            }
        };

        connection.onclose = () => {
            disconnect();
            scheduleReconnect(retriesLeft);
        };
        connection.onmessage = (event) => {
            if (event.data === 'AUTHENTICATED') {
                clearTimeout(authTimeout);
                if (retriesLeft < maxRetries) callback();
                retriesLeft = maxRetries;
            } else if (event.data === 'INVALID_TOKEN') {
                retry();
            } else if (event.data === 'FAILED_TO_CONSUME_AUTH_TICKET') {
                unavailable('Please kunne ikke bruke WebSocket-ticket for dialog. Bruker HTTP-polling.');
            } else if (event.data === eventMessage) {
                callback();
            }
        };
        void authenticate();
    }

    try {
        connect(maxRetries);
    } catch {
        unavailable('Kunne ikke åpne WebSocket for dialog. Bruker HTTP-polling.');
    }
    return () => subscription.abort();
};
