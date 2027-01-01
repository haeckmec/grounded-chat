import { Fragment, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { ReceiptFigure } from '../grounding/receipt.js';

/** The words of `GroundedText`. Figures of a verdict the reader needs no note on stay unmarked. */
export interface GroundedTextStrings {
  /** The line under a reply: how many figures were checked, and how many replaced or doubtful. */
  summary(counts: { checked: number; replaced: number; flagged: number }): string;
  /** What a verdict means to a reader. */
  verdict: Record<ReceiptFigure['verdict'], string>;
  /** Why a figure was flagged or replaced. */
  reason: Record<NonNullable<ReceiptFigure['reason']>, string>;
  /** Names what the sentence left out, such as the period of a price. */
  unstated(parts: NonNullable<ReceiptFigure['unstated']>): string;
  /** How a fact is written: its value with unit and period. */
  fact(figure: ReceiptFigure): string;
  source: string;
  /** The accessible hint on a marked figure. */
  open: string;
}

const PARTS = { en: { unit: 'the unit', period: 'the period', subject: 'what it is for' }, fr: { unit: "l'unité", period: 'la période', subject: "ce qu'il concerne" } };

const plainFact = (per: (period: string) => string, locale: string) => (figure: ReceiptFigure) =>
  [figure.value === undefined ? '' : figure.value.toLocaleString(locale, { maximumFractionDigits: 10 }), figure.unit === 'percent' ? '%' : figure.unit, figure.per && per(figure.per)].filter(Boolean).join(' ');

/** The English texts of `GroundedText`. */
export const DEFAULT_GROUNDED_TEXT_STRINGS: GroundedTextStrings = {
  summary: ({ checked, replaced, flagged }) => [`${checked} ${checked === 1 ? 'figure' : 'figures'} checked`, replaced > 0 && `${replaced} replaced`, flagged > 0 && `${flagged} to double-check`].filter(Boolean).join(', '),
  verdict: { grounded: 'Matches the source', converted: 'Converted from the source', said: 'You gave this number', flagged: 'Double-check this one', replaced: 'Replaced' },
  reason: {
    unknown: 'No source states this figure.',
    unit: 'The number is in a source, with another unit.',
    period: 'The number is in a source, for another period.',
    subject: 'The source gives this number to something else.',
  },
  unstated: (parts) => `The sentence leaves out ${parts.map((part) => PARTS.en[part]).join(' and ')}.`,
  fact: plainFact((period) => `per ${period}`, 'en-GB'),
  source: 'Source',
  open: 'show what it is based on',
};

/** The French texts of `GroundedText`. */
export const FRENCH_GROUNDED_TEXT_STRINGS: GroundedTextStrings = {
  summary: ({ checked, replaced, flagged }) => [`${checked} ${checked > 1 ? 'chiffres vérifiés' : 'chiffre vérifié'}`, replaced > 0 && `${replaced} remplacé${replaced > 1 ? 's' : ''}`, flagged > 0 && `${flagged} à revérifier`].filter(Boolean).join(', '),
  verdict: { grounded: 'Conforme à la source', converted: 'Converti depuis la source', said: 'Vous avez donné ce nombre', flagged: 'À revérifier', replaced: 'Remplacé' },
  reason: {
    unknown: "Aucune source n'indique ce chiffre.",
    unit: 'Ce nombre figure dans une source, avec une autre unité.',
    period: 'Ce nombre figure dans une source, pour une autre période.',
    subject: 'La source attribue ce nombre à autre chose.',
  },
  unstated: (parts) => `La phrase ne précise pas ${parts.map((part) => PARTS.fr[part]).join(' ni ')}.`,
  fact: plainFact((period) => `par ${{ day: 'jour', week: 'semaine', month: 'mois', year: 'an', hour: 'heure', person: 'personne' }[period] ?? period}`, 'fr-FR'),
  source: 'Source',
  open: 'voir sur quoi il repose',
};

/** Props of `GroundedText`. */
export interface GroundedTextProps {
  /** The reply as the gate released it: the offsets of `figures` point into it. */
  text: string;
  figures: readonly ReceiptFigure[];
  strings?: GroundedTextStrings | undefined;
  /** Renders the text between figures; plain text when absent. */
  renderText?: ((text: string) => ReactNode) | undefined;
}

/**
 * A reply with its receipt: every checked figure is marked in the text, and one line under it opens
 * the list of what each figure rests on. Marks differ by line style and by words, never by colour
 * alone. Figures the gate replaced say why; what the model had written is not on the receipt and so
 * can't show here.
 */
export function GroundedText({ text, figures, strings = DEFAULT_GROUNDED_TEXT_STRINGS, renderText = (part) => part }: GroundedTextProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const entries = useRef<Array<HTMLLIElement | null>>([]);
  if (figures.length === 0) return <>{renderText(text)}</>;

  function show(index: number) {
    setOpen(true);
    // The list is in the page only once it is open.
    setTimeout(() => entries.current[index]?.focus(), 0);
  }
  const count = (verdict: ReceiptFigure['verdict']) => figures.filter((figure) => figure.verdict === verdict).length;
  const parts: ReactNode[] = [];
  let at = 0;
  figures.forEach((figure, index) => {
    if (figure.start < at || figure.end > text.length) return;
    parts.push(<Fragment key={`text-${index}`}>{renderText(text.slice(at, figure.start))}</Fragment>);
    parts.push(
      <span
        key={index}
        role="button"
        tabIndex={0}
        className={`gc-figure gc-figure-${figure.verdict}`}
        aria-label={`${text.slice(figure.start, figure.end)}, ${strings.verdict[figure.verdict]}, ${strings.open}`}
        onClick={() => show(index)}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          show(index);
        }}
      >
        {text.slice(figure.start, figure.end)}
      </span>,
    );
    at = figure.end;
  });
  parts.push(<Fragment key="rest">{renderText(text.slice(at))}</Fragment>);

  return (
    <>
      {parts}
      <span className="gc-receipt">
        <button type="button" className="gc-receipt-toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          {strings.summary({ checked: figures.length, replaced: count('replaced'), flagged: count('flagged') })}
        </button>
        <ul id={id} className="gc-receipt-list" hidden={!open}>
          {figures.map((figure, index) => (
            <li
              key={index}
              tabIndex={-1}
              className={`gc-receipt-entry gc-receipt-${figure.verdict}`}
              ref={(element) => {
                entries.current[index] = element;
              }}
            >
              <strong>{strings.verdict[figure.verdict]}</strong>
              {figure.verdict !== 'replaced' && <span> · {figure.text}</span>}
              {figure.reason && <span className="gc-receipt-note">{strings.reason[figure.reason]}</span>}
              {figure.label && (
                <span className="gc-receipt-note">
                  {[figure.subject, figure.label].filter(Boolean).join(', ')}: {strings.fact(figure)}
                </span>
              )}
              {figure.unstated && <span className="gc-receipt-note">{strings.unstated(figure.unstated)}</span>}
              {figure.source && (
                <span className="gc-receipt-note">
                  {strings.source}: {figure.source.url && /^(?:https?:\/\/|\/(?!\/))/u.test(figure.source.url) ? <a href={figure.source.url} rel="noreferrer">{figure.source.label}</a> : figure.source.label}
                </span>
              )}
            </li>
          ))}
        </ul>
      </span>
    </>
  );
}
