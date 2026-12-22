/* Capture error without re-importing nais-apm + faro for veileder because its already imported in host app (veilarbpersonflate) */

import {
    ClientError,
    ForbiddenError,
    InternalServerError,
    NetworkError,
    RequestAbortedByExpiredSessionError,
    RequestBlockedByExpiredSessionError,
    UnautorizedError,
} from './fetchErrors';

declare const window: {
    captureException: typeof import('@nais/apm').captureException;
    captureMessage: typeof import('@nais/apm').captureMessage;
};

export const captureException: typeof window.captureException = (exception, options) => {
    window.captureException?.(exception, options);
};
export const captureMessage: typeof window.captureMessage = (message, level) => {
    if (window.captureMessage) {
        window.captureMessage(message, level);
    }
};

export const captureMaybeError = (errorMessage: string, error: unknown) => {
    if (error instanceof RequestBlockedByExpiredSessionError || error instanceof RequestAbortedByExpiredSessionError) {
        return;
    }
    if (
        error instanceof UnautorizedError ||
        error instanceof ForbiddenError ||
        error instanceof ClientError ||
        error instanceof InternalServerError ||
        error instanceof NetworkError
    ) {
        captureException(error, { context: { errorMessage, httpStatus: error.response.status } });
    } else if (error instanceof Error) {
        captureException(error, { context: { errorMessage } });
    } else {
        captureMessage(errorMessage);
    }
};
