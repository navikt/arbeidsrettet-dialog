import { Button, LocalAlert, Textarea } from '@navikt/ds-react';
import React, { RefObject, useContext, useRef } from 'react';
import { useFormContext } from 'react-hook-form';
import { betterErrorMessage, setCursorBeforeHilsen, MeldingInputContext, useFocusBeforeHilsen } from './inputUtils';
import { MeldingFormValues } from './MeldingInputBox';
import ManagedDialogCheckboxes from '../DialogCheckboxes';
import { useErUnderOppfolging } from '../../OppfolgingProvider';
import KladdLagret from './KladdLagret';
import { useSelectedDialog } from '../../utils/useAktivitetId';

const MeldingSideInputInner = () => {
    const { onSubmit, noeFeilet } = useContext(MeldingInputContext);
    const {
        register,
        getValues,
        formState: { errors, isSubmitting },
    } = useFormContext<MeldingFormValues>();
    const textAreaRef: RefObject<HTMLTextAreaElement | null> = useRef(null);
    useFocusBeforeHilsen(textAreaRef);

    const formHooks = register('melding');
    return (
        <form
            className="flex flex-1 flex-col overflow-hidden -m-1.5 p-1.5"
            onSubmit={onSubmit}
            noValidate
            autoComplete="off"
        >
            <div className={'overflow-hidden  flex flex-col -m-1.5 p-1.5'}>
                <Textarea
                    label="Skriv om arbeid og oppfølging"
                    hideLabel
                    id="melding_input"
                    error={
                        errors.melding ? (
                            <div>{betterErrorMessage(errors.melding, getValues('melding')).message}</div>
                        ) : null
                    }
                    className="overflow-auto -m-1.5 p-1.5"
                    {...formHooks}
                    ref={(ref) => {
                        textAreaRef.current = ref;
                        formHooks.ref(ref);
                    }}
                    placeholder={'Skriv om arbeid og oppfølging'}
                    minRows={3}
                    maxRows={100} // Will overflow before hitting max lines
                    maxLength={5000}
                    onFocus={setCursorBeforeHilsen}
                />
                <div className="self-stretch mt-2 flex justify-between items-end">
                    <Button size="small" title="Send" disabled={isSubmitting} loading={isSubmitting}>
                        Send
                    </Button>
                    <KladdLagret />
                </div>
            </div>

            {noeFeilet ? (
                <LocalAlert className="mt-4" status="error">
                    Noe gikk dessverre galt med systemet. Prøv igjen senere.
                </LocalAlert>
            ) : null}
        </form>
    );
};

export const MeldingSideInput = () => {
    const underOppfolging = useErUnderOppfolging();
    const dialog = useSelectedDialog();
    if (!dialog) return null;
    return (
        <section aria-label="Ny melding" className="flex flex-1 bg-white p-4">
            <div className="w-full flex flex-col">
                <ManagedDialogCheckboxes dialog={dialog} />
                {!underOppfolging || dialog.historisk ? null : <MeldingSideInputInner />}
            </div>
        </section>
    );
};
