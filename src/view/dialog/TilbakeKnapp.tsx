import { ChevronLeftIcon } from '@navikt/aksel-icons';
import React from 'react';
import { Link } from 'react-router';

import { useRoutes } from '../../routing/routes';

interface Props {
    className?: string;
}

export const TilbakeKnapp = ({ className }: Props) => {
    const { baseRoute } = useRoutes();

    return (
        <Link to={baseRoute()} title="Til dialoger" className={className}>
            <ChevronLeftIcon aria-hidden className="h-7 w-7 text-blue-500" />
            <span className="sr-only">Til dialoger</span>
        </Link>
    );
};
