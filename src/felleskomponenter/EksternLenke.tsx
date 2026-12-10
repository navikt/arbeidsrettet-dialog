import { Link } from '@navikt/ds-react';
import React from 'react';

import EksternLenkeIkon from './ekstern-lenke.svg?react';

const httpRegex = /^(https?):\/\/.*$/;

interface PropTypes {
    lenke: string | null;
}

const EksternLenke = (props: PropTypes) => {
    const { lenke } = props;

    const trimmetLenke = lenke?.trim();

    if (!trimmetLenke) {
        return null;
    }

    const paddaLenke = trimmetLenke.match(httpRegex) ? trimmetLenke : `http://${trimmetLenke}`;

    return (
        <Link href={paddaLenke}>
            {lenke}
            <EksternLenkeIkon aria-hidden />
        </Link>
    );
};

export default EksternLenke;
