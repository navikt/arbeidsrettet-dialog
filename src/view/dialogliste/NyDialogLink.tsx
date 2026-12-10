import { PlusIcon } from '@navikt/aksel-icons';
import { Button } from '@navikt/ds-react';
import React from 'react';
import { useRoutes } from '../../routing/routes';
import { Link } from 'react-router';
import useKansendeMelding from '../../utils/UseKanSendeMelding';

const NyDialogLink = ({ visKanIkkeSendeSom }: { visKanIkkeSendeSom: 'hidden' | 'disabled' }) => {
    const { nyRoute } = useRoutes();
    const kanSendeMelding = useKansendeMelding();

    if (visKanIkkeSendeSom == 'hidden') return null;
    if (!kanSendeMelding) {
        return (
            <Button disabled size="small" icon={<PlusIcon aria-hidden />}>
                Ny dialog
            </Button>
        );
    }
    return (
        <Button as={Link} to={nyRoute()} size="small" icon={<PlusIcon aria-hidden />}>
            Ny dialog
        </Button>
    );
};
export default NyDialogLink;
