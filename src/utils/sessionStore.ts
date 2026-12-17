import { createStore } from 'zustand/vanilla';
import { RequestAbortedByExpiredSessionError } from './fetchErrors';

export const sessionStore = createStore(() => ({
    isSessionExpired: false,
    requestAbortController: new AbortController(),
}));

export function expireSession() {
    const { isSessionExpired, requestAbortController } = sessionStore.getState();
    if (!isSessionExpired) {
        sessionStore.setState({ isSessionExpired: true });
        requestAbortController.abort(new RequestAbortedByExpiredSessionError());
    }
}
