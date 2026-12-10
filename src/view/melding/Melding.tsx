import { ExternalLinkIcon, PersonIcon } from '@navikt/aksel-icons';
import remarkBreaks from 'remark-breaks';
import { BodyShort, Chat } from '@navikt/ds-react';
import React, { ClassAttributes, FunctionComponent, HTMLAttributes } from 'react';

import { ViktigMelding } from '../../felleskomponenter/etiketer/Etikett';
import { formaterDateAndTime } from '../../utils/Date';
import { MeldingsData } from '../../utils/Typer';
import Markdown, { ExtraProps } from 'react-markdown';
import { linkifyToMarkdown } from './linkify';
import classNames from 'classnames';
import { useErVeileder } from '../Provider';

function accessibleText(erBruker: boolean, erMeldingFraBruker: boolean) {
    if (erMeldingFraBruker) {
        return erBruker ? 'Deg' : 'Bruker';
    }

    return 'Nav';
}

interface Props {
    henvendelseData: MeldingsData;
    viktigMarkering: boolean;
}

export function escapeOrderedList(text: string) {
    return text.replace(/^(\d+)\. /gm, '$1\\. ');
}

export function Melding(props: Props) {
    const { viktigMarkering } = props;
    const { avsender, sendt, tekst, avsenderId } = props.henvendelseData;
    const erVeileder = useErVeileder();
    const erBruker = !erVeileder;

    const erMeldingFraBruker: boolean = avsender === 'BRUKER';
    const date: string = formaterDateAndTime(sendt);
    const toppTekst = erMeldingFraBruker || !avsenderId ? date : `${date} - ${avsenderId}`;

    const erFraSegSelv = (erBruker && erMeldingFraBruker) || (!erBruker && !erMeldingFraBruker);

    return (
        <article className={classNames('mt-4 flex flex-1', { 'justify-end': erFraSegSelv })}>
            <BodyShort className="sr-only">{`Melding fra ${accessibleText(erBruker, erMeldingFraBruker)}`}</BodyShort>
            <Chat
                timestamp={toppTekst}
                size="small"
                avatar={erMeldingFraBruker ? <PersonIcon aria-hidden className="!h-6 !w-6" /> : <span aria-hidden>Nav</span>}
                position={erFraSegSelv ? 'right' : 'left'}
                className={`p-0 ${erFraSegSelv ? 'chat-avatar-info' : 'chat-avatar-neutral'}`}
            >
                <Chat.Bubble
                    style={
                        erFraSegSelv
                            ? {
                                  border: '1px solid #0096b1',
                                  background: '#D8F9FF',
                              }
                            : {
                                  border: '1px solid var(--ax-border-neutral)',
                                  background: '#ffffff',
                              }
                    }
                >
                    <div className="flex flex-col items-start">
                        <ViktigMelding visible={viktigMarkering} />
                        <span className="prose prose-md wrap-anywhere prose-compact mt-2 max-w-none">
                            <Markdown
                                remarkPlugins={[remarkBreaks]}
                                components={{
                                    /* Don't render headings (h1) created by adding equal signs on the next line as headings, render as normal p + hr instead */
                                    h1: renderMarkdownH1Tag,
                                    /* Don't render headings (h2) created by adding dash on the next line as headings, render as normal p + hr instead */
                                    h2: renderMarkdownH2Tag,
                                    /* Don't render the pre-tag at all, just render the children */
                                    pre: renderMarkdownPreTag,
                                    /* Don't render the code-tag, render it as a normal p instead */
                                    code: renderMarkdownCodeTag,
                                    a: renderMarkdownATag,
                                }}
                                disallowedElements={['script']}
                            >
                                {escapeOrderedList(linkifyToMarkdown(tekst))}
                            </Markdown>
                        </span>
                    </div>
                </Chat.Bubble>
            </Chat>
        </article>
    );
}

const renderMarkdownATag: FunctionComponent<
    ClassAttributes<HTMLAnchorElement> & HTMLAttributes<HTMLAnchorElement> & ExtraProps
> = ({ node, children, ...props }) => (
    <span className="inline-flex items-center">
        <a {...props} target="_blank" rel="noopener noreferrer">
            {children}
            <span className="sr-only"> (åpnes i ny fane)</span>
        </a>
        <ExternalLinkIcon className="ml-1 inline-block" aria-hidden />
    </span>
);

interface Position {
    start: { column: number };
}
const isMarkdownHeadingCreatedUsingDashOrEqualSignOnNextLine = (
    node: { children: { type: string; position?: Position }[]; position?: Position } | undefined,
) => {
    const nodeHasMultipleChildren = (node?.children?.length ?? 0) > 1;

    if (nodeHasMultipleChildren && node?.position?.start?.column === 1) {
        return true;
    }

    const firstChild = node?.children[0];
    if (firstChild?.type !== 'text') return false;
    // If position start with 1 it cant be an in-line markdown heading
    return firstChild?.position?.start?.column === 1;
};

const renderMarkdownH1Tag: FunctionComponent<
    ClassAttributes<HTMLHeadingElement> & HTMLAttributes<HTMLHeadingElement> & ExtraProps
> = ({ node, children }) => {
    if (isMarkdownHeadingCreatedUsingDashOrEqualSignOnNextLine(node)) {
        return (
            <>
                <p>{children}</p>
                <hr />
            </>
        );
    }
    return <h1>{children}</h1>;
};
const renderMarkdownH2Tag: FunctionComponent<
    ClassAttributes<HTMLHeadingElement> & HTMLAttributes<HTMLHeadingElement> & ExtraProps
> = ({ node, children }) => {
    if (isMarkdownHeadingCreatedUsingDashOrEqualSignOnNextLine(node)) {
        return (
            <>
                <p>{children}</p>
                <hr />
            </>
        );
    }
    return <h2>{children}</h2>;
};
const renderMarkdownPreTag: FunctionComponent<
    ClassAttributes<HTMLPreElement> & HTMLAttributes<HTMLPreElement> & ExtraProps
> = ({ node, children, ...props }) => {
    return children;
};
const renderMarkdownCodeTag: FunctionComponent<
    ClassAttributes<HTMLElement> & HTMLAttributes<HTMLElement> & ExtraProps
> = ({ node, children, ...props }) => {
    return <p>{children}</p>;
};
