import { create } from 'zustand';
import { Status } from '../../api/typer';
import { DialogData, KladdData, NyDialogMeldingData, SistOppdatert } from '../../utils/Typer';
import { DialogState, isDialogReloading, NyMeldingArgs, NyTradArgs, SendMeldingArgs } from '../DialogProvider';
import { fetchData } from '../../utils/Fetch';
import { DialogApi } from '../../api/UseApiBasePath';
import { isAfter } from 'date-fns';
import { devtools } from 'zustand/middleware';
import { DialogSubscription, listenForNyDialogEvents } from '../../api/nyDialogWs';
import { useShallow } from 'zustand/react/shallow';
import { hentDialogerGraphql, hentVeilarbdialogDataGraphql } from './dialogGraphql';
import { eqKladd, KladdStore } from '../KladdProvider';
import { captureMaybeError } from '../../utils/errorCapture';
import { sessionStore } from '../../utils/sessionStore';
import { useFnrStore } from '../../fnrStore';

export const initDialogState: DialogState = {
    stansVarsel: null,
    status: Status.INITIAL,
    sistOppdatert: new Date(),
    dialoger: [],
};

let personRequestController = useFnrStore.getState().fnr ? new AbortController() : undefined;

function isSelectedPerson(fnr: string | undefined) {
    return fnr === useFnrStore.getState().fnr;
}

interface PollOptions {
    fnr: string | undefined;
    useWebsockets: boolean;
    erBruker: boolean;
}

type PollConfig =
    | { fnr: undefined; mode: 'interval' }
    | { fnr: undefined; mode: 'websocket'; erBruker: true }
    | { fnr: string; mode: 'websocket'; erBruker: false };
type ActivePoll = Readonly<PollConfig & { stop: () => void }>;

function getPollConfig({ fnr, useWebsockets, erBruker }: PollOptions): PollConfig | null {
    if (erBruker) {
        return useWebsockets
            ? { fnr: undefined, mode: 'websocket', erBruker: true }
            : { fnr: undefined, mode: 'interval' };
    }
    return fnr ? { fnr, mode: 'websocket', erBruker: false } : null;
}

function startIntervalPoll(poll: () => Promise<void>) {
    const interval = setInterval(poll, 10_000);
    return () => clearInterval(interval);
}

function subscribeToWebsocketWithHttpFallback(
    subscription: DialogSubscription,
    refresh: () => Promise<void>,
    fallbackHttpPoll: () => Promise<void>,
) {
    let stopInterval: (() => void) | undefined;
    const stopWebsocket = listenForNyDialogEvents(refresh, subscription, () => {
        stopInterval = startIntervalPoll(fallbackHttpPoll);
    });
    return () => {
        stopWebsocket();
        stopInterval?.();
    };
}

type DialogStore = DialogState &
    KladdStore & {
        kladder: KladdData[];
        silentlyHentDialoger: (fnr: string | undefined) => Promise<void>;
        /* Bare dialoger og kladd */
        hentDialoger: (fnr: string | undefined) => Promise<void>;
        /* Dialoger, kladder, tilgang og stansVarsel */
        hentVeilarbdialogData: (fnr: string | undefined) => Promise<void>;
        pollForChangesUsingHttp: (fnr: string | undefined) => Promise<void>;
        subscribeToMessages(options: PollOptions): void;
        updateDialogInDialoger: (dialogData: DialogData) => DialogData;
        updateDialogWithNewDialog: (dialogData: DialogData) => DialogData;
        stopDialogPolling: () => void;
        setStatus: (status: Status, actionName?: string) => void;
        activePoll: ActivePoll | null;
        nyDialog: (melding: NyTradArgs) => Promise<DialogData | undefined>;
        nyMelding: (melding: NyMeldingArgs) => Promise<DialogData | undefined>;
        sendMelding: (melding: NyDialogMeldingData) => Promise<DialogData | undefined>;
    };

export const useDialogStore = create(
    devtools<DialogStore>(
        (set, get) => ({
            // Data
            // Try to keeep flat datastructure, Zustand "automerges" state on first level only
            ...initDialogState,
            activePoll: null,
            kladder: [] as KladdData[],
            kladdStatus: Status.INITIAL,
            // Actions / functions / mutations

            /* Silent as in don't set status to pending which will trigger spinners */
            silentlyHentDialoger: async (fnr) => {
                if (!isSelectedPerson(fnr)) return;
                const signal = personRequestController?.signal;

                return hentDialogerGraphql(fnr, signal)
                    .then(({ data, errors }) => {
                        if (!signal?.aborted && data) {
                            const { dialoger, kladder } = data;
                            set(
                                {
                                    status: Status.OK,
                                    sistOppdatert: new Date(),
                                    error: undefined,
                                    // Data fields
                                    dialoger,
                                    kladder,
                                },
                                false, // flag for overwriting state, default false but needs to be provided when naming actions
                                'hentDialoger/fulfilled',
                            );
                        }

                        if (!signal?.aborted && errors && errors.length > 0) {
                            set(
                                (prevState) => ({ ...prevState, status: Status.ERROR, error: errors[0].message }),
                                false,
                                'hentDialoger/error',
                            );
                        }
                    })
                    .catch((e) => {
                        if (signal?.aborted) return;
                        captureMaybeError(`Kunne ikke hente dialogdata ${e.toString()}`, e);
                        set(
                            (prevState) => ({ ...prevState, status: Status.ERROR, error: e }),
                            false,
                            'hentDialoger/error',
                        );
                    });
            },
            hentDialoger: async (fnr) => {
                if (!isSelectedPerson(fnr)) return;

                set(
                    (state) => ({
                        status: isDialogReloading(state.status) ? Status.RELOADING : Status.PENDING,
                        error: undefined,
                    }),
                    false,
                    'hentDialoger/pending',
                );
                const { silentlyHentDialoger } = get();
                await silentlyHentDialoger(fnr);
            },
            hentVeilarbdialogData: async (fnr) => {
                if (!isSelectedPerson(fnr)) return;
                const signal = personRequestController?.signal;

                set(
                    (state) => ({
                        status: isDialogReloading(state.status) ? Status.RELOADING : Status.PENDING,
                        error: undefined,
                    }),
                    false,
                    'hentVeilarbDialogData/pending',
                );
                return hentVeilarbdialogDataGraphql(fnr, signal)
                    .then(({ data, errors }) => {
                        if (!signal?.aborted && data) {
                            const { dialoger, kladder, tilgang, stansVarsel } = data;
                            set(
                                {
                                    status: Status.OK,
                                    sistOppdatert: new Date(),
                                    error: undefined,
                                    // Data fields
                                    dialoger,
                                    tilgang,
                                    kladder,
                                    stansVarsel,
                                },
                                false, // flag for overwriting state, default false but needs to be provided when naming actions
                                'hentVeilarbDialogData/fulfilled',
                            );
                        }
                        if (!signal?.aborted && errors && errors.length > 0) {
                            set(
                                (prevState) => ({ ...prevState, status: Status.ERROR, error: errors[0].message }),
                                false,
                                'hentVeilarbDialogData/error',
                            );
                        }
                    })
                    .catch((e) => {
                        if (signal?.aborted) return;
                        captureMaybeError(`Kunne ikke hente dialogdata ${e.toString()}`, e);
                        set(
                            (prevState) => ({ ...prevState, status: Status.ERROR, error: e }),
                            false,
                            'hentVeilarbDialogData/error',
                        );
                    });
            },
            subscribeToMessages(options) {
                const { activePoll, stopDialogPolling, pollForChangesUsingHttp, silentlyHentDialoger } = get();
                const config = sessionStore.getState().isSessionExpired ? null : getPollConfig(options);

                if (!config) {
                    stopDialogPolling();
                } else if (activePoll?.fnr !== config.fnr || activePoll?.mode !== config.mode) {
                    stopDialogPolling();
                    const pollOnFnrUsingHttp = () => pollForChangesUsingHttp(config.fnr);
                    const stop =
                        config.mode === 'websocket'
                            ? subscribeToWebsocketWithHttpFallback(
                                  config,
                                  () => silentlyHentDialoger(config.fnr),
                                  pollOnFnrUsingHttp,
                              )
                            : startIntervalPoll(pollOnFnrUsingHttp);
                    set({ activePoll: { ...config, stop } }, false, 'subscribeToMessages');
                }
            },
            stopDialogPolling: () => {
                const { activePoll } = get();
                if (activePoll) {
                    set({ activePoll: null }, false, 'stopDialogPolling');
                    activePoll.stop();
                }
            },
            pollForChangesUsingHttp: async (fnr) => {
                try {
                    const { activePoll } = get();
                    const { sistOppdatert: remoteSistOppdatert } = await fetchData<SistOppdatert>(
                        DialogApi.sistOppdatert,
                        {
                            method: 'POST',
                            body: !fnr ? undefined : JSON.stringify({ fnr }),
                        },
                    );
                    const state = get();
                    if (
                        state.activePoll === activePoll &&
                        remoteSistOppdatert &&
                        isAfter(remoteSistOppdatert, state.sistOppdatert)
                    ) {
                        await state.silentlyHentDialoger(fnr);
                    }
                } catch (error) {
                    captureMaybeError('Kunne ikke hente sist oppdatert', error);
                }
            },
            setStatus: (status: Status, actionName: string = 'dialogStore/setStatus') => {
                set({ status }, false, actionName);
            },
            updateDialogInDialoger: (dialog: DialogData): DialogData => {
                set(
                    ({ dialoger }) => {
                        let index = dialoger.findIndex((d) => d.id === dialog.id);
                        if (index == -1) {
                            index = dialoger.length + 1;
                        }
                        const nyeDialoger = [
                            ...dialoger.slice(0, index),
                            dialog,
                            ...dialoger.slice(index + 1, dialoger.length),
                        ];
                        return { status: Status.OK, dialoger: nyeDialoger, error: undefined };
                    },
                    false,
                    'updateDialogInDialoger',
                );
                return dialog;
            },
            nyDialog: ({ melding, aktivitetId, fnr, tema, venterPaaSvarFraBruker }: NyTradArgs) => {
                const { sendMelding } = get();
                return sendMelding({
                    tekst: melding,
                    overskrift: tema,
                    dialogId: undefined,
                    aktivitetId,
                    fnr,
                    venterPaaSvarFraBruker,
                });
            },
            nyMelding: ({ melding, dialog, fnr }: NyMeldingArgs) => {
                const { sendMelding } = get();
                return sendMelding({ tekst: melding, dialogId: dialog.id, fnr });
            },
            sendMelding: async (nyDialogData: SendMeldingArgs) => {
                set({ status: Status.RELOADING }, false, 'sendMelding/pending');
                return fetchData<DialogData>(DialogApi.opprettDialog, {
                    method: 'POST',
                    body: JSON.stringify(nyDialogData),
                })
                    .then((dialog) => {
                        const { updateDialogInDialoger, updateDialogWithNewDialog } = get();
                        if (nyDialogData.dialogId) {
                            updateDialogInDialoger(dialog);
                        } else {
                            updateDialogWithNewDialog(dialog);
                        }
                        set({ status: Status.OK }, false, 'sendMelding/fulfilled');
                        return dialog;
                    })
                    .catch((err) => {
                        captureMaybeError(`Kunne ikke sende melding: ${err.toString()}`, err);
                        set({ status: Status.ERROR }, false, 'sendMelding/rejected');
                        return undefined;
                    });
            },
            updateDialogWithNewDialog: (dialogData: DialogData) => {
                set(
                    ({ dialoger }) => {
                        return {
                            dialoger: [...dialoger, dialogData],
                            status: Status.OK,
                            error: undefined,
                        };
                    },
                    false,
                    'dialogStore/newDialogThread',
                );
                return dialogData;
            },
            oppdaterKladd: (kladd: KladdData & { fnr: string | undefined }) => {
                set(
                    ({ kladder }) => {
                        const { dialogId, aktivitetId } = kladd;
                        const nyKladder = [...kladder.filter((k) => !eqKladd(k, dialogId, aktivitetId)), kladd];
                        return { kladdStatus: Status.RELOADING, kladder: nyKladder };
                    },
                    false,
                    'oppdaterKladd/pending',
                );
                fetchData<void>(DialogApi.kladd, {
                    method: 'post',
                    body: JSON.stringify({ ...kladd }),
                })
                    .then(() => set({ kladdStatus: Status.OK }, false, 'oppdaterKladd/fulfilled'))
                    .catch(() => set({ kladdStatus: Status.OK }, false, 'oppdaterKladd/rejected'));
            },
            slettKladd: (dialogId, aktivitetId) => {
                set(
                    ({ kladder }) => {
                        const ny = kladder.filter((k) => !eqKladd(k, dialogId, aktivitetId));
                        return { kladder: ny };
                    },
                    false,
                    'oppdaterKladd/delete',
                );
            },
        }),
        { name: 'DialogStore' },
    ),
);

useFnrStore.subscribe(({ fnr }, previous) => {
    if (fnr === previous.fnr) return;

    personRequestController?.abort();
    personRequestController = fnr ? new AbortController() : undefined;
    useDialogStore.getState().stopDialogPolling();
    useDialogStore.setState(
        {
            ...initDialogState,
            sistOppdatert: new Date(),
            tilgang: undefined,
            error: undefined,
            kladder: [],
            kladdStatus: Status.INITIAL,
        },
        false,
        'dialogStore/personbytte',
    );
});

sessionStore.subscribe(({ isSessionExpired }) => {
    if (isSessionExpired) useDialogStore.getState().stopDialogPolling();
});

export const useHentVeilarbdialogData = () => useDialogStore(useShallow((store) => store.hentVeilarbdialogData));
export const useHentDialoger = () => useDialogStore(useShallow((store) => store.hentVeilarbdialogData));
export const useSilentlyHentDialoger = () => useDialogStore(useShallow((store) => store.silentlyHentDialoger));
export const useHarSkrivetilgangTilBruker = () => useDialogStore((store) => store.tilgang?.harSkrivetilgangTilBruker);
export const useGjeldendeStansVarselDialogId = () => useDialogStore((store) => store.stansVarsel?.tilhorendeDialogId);
