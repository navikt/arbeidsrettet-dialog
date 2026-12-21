import React, { useContext, useEffect } from 'react';

import { Status, hasData } from '../api/typer';
import { AktivitetToggleProvider } from './AktivitetToggleContext';
import { DialogContext, useDialogDataProvider } from './DialogProvider';
import { useFeatureToggleProvider } from '../featureToggle/FeatureToggleProvider';
import { FeatureToggle } from '../featureToggle/const';
import { ViewStateProvider } from './ViewState';
import { useDialogStore } from './dialogProvider/dialogStore';
import { useShallow } from 'zustand/react/shallow';

export const FNRContext = React.createContext<string | undefined>(undefined);
export const ErVeilederContext = React.createContext<boolean>(false);
export const useFnrContext = () => useContext(FNRContext);
export const useErVeileder = () => useContext(ErVeilederContext);

type ProviderType<T> = {
    data?: T;
    status: Status;
};

export function dataOrUndefined<T>(context: ProviderType<T>): T | undefined {
    return hasData(context.status) ? context.data : undefined;
}

interface Props {
    fnr?: string;
    enhet?: string;
    erVeileder: boolean;
    children: React.ReactNode;
    visAktivitetDefault?: boolean;
}

export function Provider(props: Props) {
    const { fnr, children, visAktivitetDefault, erVeileder } = props;
    const { data: feature, status: featureStatus } = useFeatureToggleProvider();
    const dialogDataProvider = useDialogDataProvider();

    const { subscribeToMessages, stopDialogPolling, dialogstatus } = useDialogStore(
        useShallow((store) => ({
            subscribeToMessages: store.subscribeToMessages,
            stopDialogPolling: store.stopDialogPolling,
            dialogstatus: store.status,
        })),
    );

    useEffect(() => {
        return () => stopDialogPolling();
    }, [fnr, stopDialogPolling]);

    const dialogStatusOk = hasData(dialogstatus);
    const featureStatusOk = hasData(featureStatus);

    const klarTilAaPolle = dialogStatusOk && (erVeileder || featureStatusOk || featureStatus === Status.ERROR);
    const useWebsockets = featureStatusOk && feature[FeatureToggle.USE_WEBSOCKETS] === true;

    useEffect(() => {
        if (!klarTilAaPolle) return;
        subscribeToMessages({
            erBruker: !erVeileder,
            fnr,
            useWebsockets,
        });
    }, [klarTilAaPolle, fnr, erVeileder, useWebsockets, subscribeToMessages]);

    return (
        <DialogContext.Provider value={dialogDataProvider}>
            <ErVeilederContext.Provider value={props.erVeileder}>
                <FNRContext.Provider value={fnr}>
                    <ViewStateProvider>
                        <AktivitetToggleProvider defaultValue={visAktivitetDefault || false}>
                            {children}
                        </AktivitetToggleProvider>
                    </ViewStateProvider>
                </FNRContext.Provider>
            </ErVeilederContext.Provider>
        </DialogContext.Provider>
    );
}
