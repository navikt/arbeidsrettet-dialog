import { v4 as uuidv4 } from 'uuid';
import { Env, getEnv } from '../utils/envUtil';
import { captureMessage } from '../utils/errorCapture';
import { fetchProtected } from '../utils/Fetch';
import { ClientError, ForbiddenError, InternalServerError, NetworkError, UnautorizedError } from '../utils/fetchErrors';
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

function describeTicketError(error: unknown): string {
    if (
        error instanceof ClientError ||
        error instanceof ForbiddenError ||
        error instanceof InternalServerError ||
        error instanceof NetworkError ||
        error instanceof UnautorizedError
    ) {
        return `HTTP ${error.response.status}`;
    }
    return error instanceof TypeError ? 'TypeError' : 'ukjent feil';
}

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
            const reconnectScheduledTimer = setTimeout(() => {
                subscription.signal.removeEventListener('abort', cancelReconnect);
                try {
                    connect(retriesLeft - 1);
                } catch {
                    scheduleReconnect(retriesLeft - 1);
                }
            }, reconnectTimeWithJitter(retriesLeft));
            const cancelReconnect = () => clearTimeout(reconnectScheduledTimer);
            subscription.signal.addEventListener('abort', cancelReconnect, { once: true });
        }
    }

    function connect(retriesLeft: number) {
        const connection = new WebSocket(socketUrl);
        const lifetime = new AbortController();

        const cleanupSocket = () => {
            clearTimeout(authTimeout);
            // End this connection's ticket request even when the subscription will reconnect.
            lifetime.abort();
            connection.onopen = null;
            connection.onmessage = null;
            connection.onclose = null;
            subscription.signal.removeEventListener('abort', closeSocket);
        };
        const closeSocket = () => {
            cleanupSocket();
            connection.close();
        };
        subscription.signal.addEventListener('abort', closeSocket, { once: true });
        const retry = () => {
            closeSocket();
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
            } catch (error) {
                if (!lifetime.signal.aborted) {
                    unavailable(
                        `Kunne ikke hente WebSocket-ticket for dialog (${describeTicketError(error)}). Bruker HTTP-polling.`,
                    );
                }
            }
        };

        connection.onclose = () => {
            cleanupSocket();
            scheduleReconnect(retriesLeft);
        };
        connection.onmessage = (event) => {
            if (event.data === 'AUTHENTICATED') {
                clearTimeout(authTimeout);
                retriesLeft = maxRetries;
            } else if (event.data === 'INVALID_TOKEN' || event.data === 'FAILED_TO_CONSUME_AUTH_TICKET') {
                retry();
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
