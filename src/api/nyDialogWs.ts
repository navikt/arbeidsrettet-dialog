import { v4 as uuidv4 } from 'uuid';
import { captureMaybeError } from '../utils/errorCapture';
import { fetchProtected } from '../utils/Fetch';

const PLEASE_URL = (import.meta.env.VITE_PLEASE_API_URL || '').replace('https://', '');
const ticketUrl = `/please/ws-auth-ticket`;
const socketUrl = `ws://${PLEASE_URL}/ws`;

enum EventTypes {
    NY_MELDING = 'NY_DIALOGMELDING_FRA_BRUKER_TIL_NAV',
}

export enum EventType {
    NY_DIALOGMELDING_FRA_BRUKER_TIL_NAV = 'NY_DIALOGMELDING_FRA_BRUKER_TIL_NAV',
    NY_DIALOGMELDING_FRA_NAV_TIL_BRUKER = 'NY_DIALOGMELDING_FRA_NAV_TIL_BRUKER',
}

interface SubscriptionPayload {
    subscriptionKey: string;
    events: EventType[];
}

const maxRetries = 10;
const getTicket = (body: SubscriptionPayload, signal: AbortSignal): Promise<string> => {
    return fetchProtected(
        ticketUrl,
        {
            body: JSON.stringify(body),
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

export const listenForNyDialogEvents = (callback: () => void, fnr: string, events: EventType[]) => {
    const body = { subscriptionKey: fnr, events };
    const subscription = new AbortController();

    function scheduleReconnect(retriesLeft: number) {
        if (!subscription.signal.aborted && retriesLeft > 0) {
            const timer = setTimeout(() => {
                subscription.signal.removeEventListener('abort', cancelReconnect);
                try {
                    connect(retriesLeft - 1);
                } catch (error) {
                    captureMaybeError('Failed to reconnect dialog WebSocket', error);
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

        const authenticate = async () => {
            try {
                const ticket = await getTicket(body, lifetime.signal);
                if (!lifetime.signal.aborted) {
                    if (connection.readyState === WebSocket.OPEN) connection.send(ticket);
                    else connection.onopen = () => connection.send(ticket);
                }
            } catch (error) {
                if (!lifetime.signal.aborted) {
                    captureMaybeError('Failed to authenticate dialog WebSocket', error);
                }
            }
        };

        connection.onclose = () => {
            disconnect();
            scheduleReconnect(retriesLeft);
        };
        connection.onmessage = (event) => {
            if (event.data === 'INVALID_TOKEN') {
                void authenticate();
            } else if (event.data !== 'AUTHENTICATED') {
                if (JSON.parse(event.data) === EventTypes.NY_MELDING) callback();
            }
        };
        void authenticate();
    }

    connect(maxRetries);
    return () => subscription.abort();
};
