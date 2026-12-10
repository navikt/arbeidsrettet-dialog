import { Heading } from '@navikt/ds-react';
import React, { useEffect, useRef } from 'react';

import { compareDates } from '../../utils/Date';
import { DialogData, MeldingsData, StringOrNull } from '../../utils/Typer';
import DialogSendtBekreftelse from '../dialog/DialogSendtBekreftelse';
import LestAvTidspunkt from '../lest/LestTidspunkt';
import { Melding } from './Melding';

interface Props {
    dialogData: DialogData;
}

function sisteLesteHenvendelse(lest: StringOrNull, henvendelser: MeldingsData[]) {
    if (!lest) {
        return null;
    }

    const lesteMeldinger = henvendelser.filter((henvendelse) => compareDates(henvendelse.sendt, lest) >= 0);
    const sistLeste = lesteMeldinger[lesteMeldinger.length - 1];
    return sistLeste ? sistLeste.id : null;
}

export function Meldinger(props: Props) {
    const { lestAvBrukerTidspunkt, henvendelser } = props.dialogData;
    const meldingListRef = useRef<HTMLElement>(null);
    const sorterteHenvendelser = !!henvendelser ? henvendelser.sort((a, b) => compareDates(b.sendt, a.sendt)) : [];

    useEffect(() => {
        requestAnimationFrame(() => {
            if (meldingListRef) {
                meldingListRef.current?.scrollTo({ top: meldingListRef.current.scrollHeight, behavior: 'auto' });
            }
        });
    }, [henvendelser]);

    if (!henvendelser) {
        return null;
    }

    const erViktig = props.dialogData.egenskaper[0] === 'ESKALERINGSVARSEL';
    const sisteHenvendelseLestAvBruker = sisteLesteHenvendelse(lestAvBrukerTidspunkt, sorterteHenvendelser);

    return (
        <section
            id="henvendelse-scroll-list"
            aria-label="Meldinger"
            className="grow overflow-y-scroll relative bg-ax-bg-sunken px-4 xl:justify-center focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-(--ax-border-focus)"
            ref={meldingListRef}
            tabIndex={0}
        >
            <div className="xl:w-full flex flex-col justify-end">
                <Heading level="2" size={'medium'} className="sr-only">
                    Meldinger
                </Heading>
                <ol role="list" className="mb-4 flex flex-col list-none m-0 p-0">
                    {sorterteHenvendelser.map((henvendelse, index) => (
                        <li key={henvendelse.id} className="flex flex-col">
                            <Melding
                                henvendelseData={henvendelse}
                                viktigMarkering={(erViktig && index === 0) || henvendelse.viktig}
                            />
                            {henvendelse.id === sisteHenvendelseLestAvBruker ? (
                                <LestAvTidspunkt tidspunkt={lestAvBrukerTidspunkt!} />
                            ) : null}
                        </li>
                    ))}
                </ol>
                <DialogSendtBekreftelse />
            </div>
        </section>
    );
}
