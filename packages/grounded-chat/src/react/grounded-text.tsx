import { Fragment, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { formula } from '../grounding/calculate.js';
import type { ReceiptFigure } from '../grounding/receipt.js';

/** The words of `GroundedText`. Figures of a verdict the reader needs no note on stay unmarked. */
export interface GroundedTextStrings {
  /** The line under a reply: how many figures were checked, and how many replaced or doubtful. */
  summary(counts: { checked: number; replaced: number; flagged: number }): string;
  /** What a verdict means to a reader. */
  verdict: Record<Exclude<ReceiptFigure['verdict'], 'calculated'>, string> & { calculated?: string | undefined };
  /** Why a figure was flagged or replaced. */
  reason: Record<Exclude<NonNullable<ReceiptFigure['reason']>, 'aspect' | 'calculation'>, string> & { aspect?: string | undefined; calculation?: string | undefined };
  /** Names what the sentence left out, such as the period of a price. */
  unstated(parts: NonNullable<ReceiptFigure['unstated']>): string;
  /** How a fact is written: its value with unit and period. */
  fact(figure: ReceiptFigure): string;
  source: string;
  /** The line on a reply whose wrong figure was written again before it was shown. English when absent. */
  corrected?: string | undefined;
  /** How a calculation is written, such as "2100 − 1676 = 424". English number format when absent. */
  calculation?: ((figure: ReceiptFigure) => string) | undefined;
  /** The accessible hint on a marked figure. */
  open: string;
}

const PARTS = { en: { unit: 'the unit', period: 'the period', subject: 'what it is for' }, fr: { unit: "l'unité", period: 'la période', subject: "ce qu'il concerne" } };

const plainFact = (per: (period: string) => string, locale: string) => (figure: ReceiptFigure) =>
  [figure.value === undefined ? '' : figure.value.toLocaleString(locale, { maximumFractionDigits: 10 }), figure.unit === 'percent' ? '%' : figure.unit, figure.per && per(figure.per)].filter(Boolean).join(' ');

const plainCalculation = (locale: string) => (figure: ReceiptFigure) =>
  figure.calculation && figure.value !== undefined ? formula({ ...figure.calculation, from: figure.calculation.from.map((part) => ({ label: '', value: part.value ?? NaN })) }, figure.value, (value) => value.toLocaleString(locale, { maximumFractionDigits: 10 })) : '';

/** The English texts of `GroundedText`. */
export const DEFAULT_GROUNDED_TEXT_STRINGS: GroundedTextStrings = {
  summary: ({ checked, replaced, flagged }) => [`${checked} ${checked === 1 ? 'figure' : 'figures'} checked`, replaced > 0 && `${replaced} replaced`, flagged > 0 && `${flagged} to double-check`].filter(Boolean).join(', '),
  verdict: { grounded: 'Matches the source', converted: 'Converted from the source', calculated: 'Calculated from the source', said: 'You gave this number', flagged: 'Double-check this one', replaced: 'Replaced' },
  reason: {
    unknown: 'No source states this figure.',
    unit: 'The number is in a source, with another unit.',
    period: 'The number is in a source, for another period.',
    subject: 'The source gives this number to something else.',
    aspect: 'The source gives this number to another figure of the same thing.',
    calculation: 'This number was calculated, and the sentence does not plainly say what it is.',
  },
  unstated: (parts) => `The sentence leaves out ${parts.map((part) => PARTS.en[part]).join(' and ')}.`,
  fact: plainFact((period) => `per ${period}`, 'en-GB'),
  source: 'Source',
  corrected: 'Rechecked before you saw it',
  calculation: plainCalculation('en-GB'),
  open: 'show what it is based on',
};

/** The French texts of `GroundedText`. */
export const FRENCH_GROUNDED_TEXT_STRINGS: GroundedTextStrings = {
  summary: ({ checked, replaced, flagged }) => [`${checked} ${checked > 1 ? 'chiffres vérifiés' : 'chiffre vérifié'}`, replaced > 0 && `${replaced} remplacé${replaced > 1 ? 's' : ''}`, flagged > 0 && `${flagged} à revérifier`].filter(Boolean).join(', '),
  verdict: { grounded: 'Conforme à la source', converted: 'Converti depuis la source', calculated: 'Calculé à partir de la source', said: 'Vous avez donné ce nombre', flagged: 'À revérifier', replaced: 'Remplacé' },
  reason: {
    unknown: "Aucune source n'indique ce chiffre.",
    unit: 'Ce nombre figure dans une source, avec une autre unité.',
    period: 'Ce nombre figure dans une source, pour une autre période.',
    subject: 'La source attribue ce nombre à autre chose.',
    aspect: 'La source attribue ce nombre à un autre montant du même élément.',
    calculation: "Ce nombre est le résultat d'un calcul, et la phrase ne dit pas clairement ce qu'il représente.",
  },
  unstated: (parts) => `La phrase ne précise pas ${parts.map((part) => PARTS.fr[part]).join(' ni ')}.`,
  fact: plainFact((period) => `par ${{ day: 'jour', week: 'semaine', month: 'mois', year: 'an', hour: 'heure', person: 'personne' }[period] ?? period}`, 'fr-FR'),
  source: 'Source',
  corrected: "Revérifié avant de s'afficher",
  calculation: plainCalculation('fr-FR'),
  open: 'voir sur quoi il repose',
};

/** Props of `GroundedText`. */
export interface GroundedTextProps {
  /** The reply as the gate released it: the offsets of `figures` point into it. */
  text: string;
  figures: readonly ReceiptFigure[];
  /** True when a wrong figure was written again before this was shown. */
  corrected?: boolean | undefined;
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
export function GroundedText({ text, figures, corrected = false, strings = DEFAULT_GROUNDED_TEXT_STRINGS, renderText = (part) => part }: GroundedTextProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const entries = useRef<Array<HTMLLIElement | null>>([]);
  if (figures.length === 0) return <>{renderText(text)}</>;

  function show(index: number) {
    setOpen(true);
    // The list is in the page only once it is open.
    setTimeout(() => entries.current[index]?.focus(), 0);
  }
  const verdictText = (figure: ReceiptFigure) => strings.verdict[figure.verdict] ?? DEFAULT_GROUNDED_TEXT_STRINGS.verdict[figure.verdict];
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
        aria-label={`${text.slice(figure.start, figure.end)}, ${verdictText(figure)}, ${strings.open}`}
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
        {corrected && <span className="gc-receipt-corrected"> · {strings.corrected ?? DEFAULT_GROUNDED_TEXT_STRINGS.corrected}</span>}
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
              <strong>{verdictText(figure)}</strong>
              {figure.verdict !== 'replaced' && <span> · {figure.text}</span>}
              {figure.reason && <span className="gc-receipt-note">{strings.reason[figure.reason] ?? DEFAULT_GROUNDED_TEXT_STRINGS.reason[figure.reason]}</span>}
              {figure.calculation && <span className="gc-receipt-note">{(strings.calculation ?? DEFAULT_GROUNDED_TEXT_STRINGS.calculation!)(figure)}</span>}
              {(figure.calculation?.from ?? []).map((part, at) => (
                <span key={at} className="gc-receipt-note">
                  {[part.subject, part.label].filter(Boolean).join(', ')}: {strings.fact({ ...part, start: 0, end: 0, text: '', verdict: 'grounded' })}
                </span>
              ))}
              {figure.label && !figure.calculation && (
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
