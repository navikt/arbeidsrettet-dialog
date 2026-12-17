/* Capture error without re-importing nais-apm + faro for veileder because its already imported in host app (veilarbpersonflate) */

/* Make sure to not import sentry for types, just create a similar type */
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
    captureException: (exception: any) => void;
    captureMessage: typeof import('@nais/apm').captureMessage;
};

export const captureException = (exception: Error) => {
    if (window.captureException) {
        window.captureException(exception);
    }
};
export const captureMessage: typeof window.captureMessage = (message, level) => {
    if (window.captureMessage) {
        window.captureMessage(message, level);
    }
};

export const captureMaybeError = (errorMessage: string, error: Error | any) => {
    if (error instanceof RequestBlockedByExpiredSessionError ||
        error instanceof RequestAbortedByExpiredSessionError) {
        return;
    }
    if (
        error instanceof UnautorizedError ||
        error instanceof ForbiddenError ||
        error instanceof ClientError ||
        error instanceof InternalServerError ||
        error instanceof NetworkError
    ) {
        error.message = errorMessage;
        captureException(error);
    } else if (error instanceof Error) {
        captureException(new Error(errorMessage, { cause: error }));
    } else {
        captureMessage(errorMessage);
    }
};
