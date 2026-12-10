import { Heading, Link } from '@navikt/ds-react';
import classNames from 'classnames';
import React, { Ref, Suspense, useEffect, useRef } from 'react';
import { Await } from 'react-router';
import { AKTIVITETSPLAN_URL, MINSIDE_URL } from '../../constants';
import { useDialoger } from '../DialogProvider';
import InfoVedIngenDialoger from '../info/InfoVedIngenDialoger';
import OmDialogLenke from '../info/OmDialogLenke';
import DialogListe from './DialogListe';
import NyDialogLink from './NyDialogLink';
import { useErVeileder } from '../Provider';
import { useRootLoaderData } from '../../routing/loaders';
import { useIsDialogOrNyRoute } from '../../routing/routes';

const DialogOversiktHeader = ({
    erVeileder,
    headingRef,
}: {
    erVeileder: boolean;
    headingRef: Ref<HTMLHeadingElement>;
}) => {
    if (erVeileder) return null;
    return (
        <div className="flex flex-col gap-y-2 border-b border-ax-border-neutral-subtle px-4 pb-2 pt-4">
            <div className="flex gap-x-4 ">
                {!erVeileder ? (
                    <>
                        <Link href={MINSIDE_URL}>Min side</Link>
                        <Link href={AKTIVITETSPLAN_URL}>Aktivitetsplan</Link>
                    </>
                ) : null}
            </div>
            {!erVeileder ? (
                <Heading ref={headingRef} tabIndex={-1} className="focus:outline-none" level="1" size="medium">
                    Dialog med veilederen din
                </Heading>
            ) : null}
        </div>
    );
};

const useFokusVedRetur = (erVeileder: boolean) => {
    const isDialogOrNyRoute = useIsDialogOrNyRoute();
    const forrigeVarDialogEllerNy = useRef(isDialogOrNyRoute);
    const headingRef = useRef<HTMLHeadingElement>(null);
    const listeRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (forrigeVarDialogEllerNy.current && !isDialogOrNyRoute) {
            (erVeileder ? listeRef : headingRef).current?.focus();
        }
        forrigeVarDialogEllerNy.current = isDialogOrNyRoute;
    }, [isDialogOrNyRoute, erVeileder]);

    return { headingRef, listeRef };
};

const DialogOversikt = () => {
    const dialoger = useDialoger();
    const isDialogOrNyRoute = useIsDialogOrNyRoute();
    const erVeileder = useErVeileder();
    const ingenDialoger = dialoger.length === 0;
    const erSidebar = isDialogOrNyRoute;
    const loaderData = useRootLoaderData();
    const { headingRef, listeRef } = useFokusVedRetur(erVeileder);

    return (
        <div
            className={classNames(
                /* Hvis liten skjerm, bare vis dialog-liste på "Homepage", ikke som sideBar  */
                { 'hidden md:flex': erSidebar },
                { flex: !erSidebar },
                'w-full grow flex-col md:border-r border-ax-border-neutral-subtle md:max-w-xs xl:min-w-[320px] xl:max-w-[320px]',
            )}
        >
            <DialogOversiktHeader erVeileder={erVeileder} headingRef={headingRef} />
            <div className="relative flex flex-1 flex-col overflow-y-scroll border-r border-ax-border-neutral-subtle bg-ax-bg-sunken p-2">
                <>
                    <div className="flex gap-2 p-1 pb-2">
                        <NyDialogLink visKanIkkeSendeSom={'disabled'} />
                        <OmDialogLenke />
                    </div>
                    <Suspense>
                        <Await resolve={loaderData.dialoger}>
                            {ingenDialoger ? <InfoVedIngenDialoger className="mt-4 h-full md:hidden" /> : null}
                        </Await>
                    </Suspense>
                </>
                <DialogListe ref={listeRef} />
            </div>
        </div>
    );
};

export default DialogOversikt;
