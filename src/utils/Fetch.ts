import { captureMessage } from './errorCapture';
import {
    ClientError,
    ForbiddenError,
    InternalServerError,
    NetworkError,
    RequestAbortedByExpiredSessionError,
    RequestBlockedByExpiredSessionError,
    UnautorizedError,
} from './fetchErrors';
import { expireSession, sessionStore } from './sessionStore';

function getCookie(name: string) {
    const re = new RegExp(`${name}=([^;]+)`);
    const match = re.exec(document.cookie);
    return match !== null ? match[1] : '';
}

function getHeaders() {
    // Hvis du legger til flere headers husk å whitelist headeren i ./utils/UseFetch.ts
    return {
        'Content-Type': 'application/json',
        'Nav-Consumer-Id': 'arbeidsrettet-dialog',
        NAV_CSRF_PROTECTION: getCookie('NAV_CSRF_PROTECTION') // eslint-disable-line quote-props
    };
}

const REQUEST_CONFIG: RequestInit = {
    credentials: 'same-origin',
    headers: getHeaders(),

};

export function fetchData<T>(url: string, config: RequestInit = {}): Promise<T> {
    return fetchProtected(url, { ...config, ...REQUEST_CONFIG }, toJson);
}

export async function fetchProtected<T>(
    url: string,
    config: RequestInit,
    readBody: (response: Response) => T | Promise<T>,
): Promise<T> {
    const {
        isSessionExpired,
        requestAbortController: { signal: sessionAbortSignal },
    } = sessionStore.getState();
    if (isSessionExpired) {
        captureMessage('protected_request_blocked_after_401', 'warning');
        throw new RequestBlockedByExpiredSessionError();
    }

    const signal = config.signal ? AbortSignal.any([sessionAbortSignal, config.signal]) : sessionAbortSignal;
    try {
        const response = await fetch(url, { ...config, signal });
        signal.throwIfAborted();
        const result = await readBody(await handterStatuskode(response));
        signal.throwIfAborted();
        return result;
    } catch (error) {
        if (
            error instanceof DOMException &&
            error.name === 'AbortError' &&
            signal.reason instanceof RequestAbortedByExpiredSessionError
        ) {
            throw signal.reason;
        }
        throw error;
    }
}

async function handterStatuskode(response: Response) {
    if (response.status >= 200 && response.status < 300 && response.ok) {
        return response;
    }
    if (response.status === 401) {
        expireSession();
        throw new UnautorizedError(response);
    }
    if (response.status === 403) {
        throw new ForbiddenError(response);
    }
    if (response.status >= 400 && response.status <= 500) {
        throw new ClientError(response, await response.text());
    }
    if (response.status >= 500) {
        throw new InternalServerError(response);
    }
    throw new NetworkError(response);
}

export function toJson(response: Response) {
    if (response.status !== 204) {
        // No content
        return response.json();
    }
    return response;
}
