/** The company's decision form: what each claim line starts with and whether it can be sent. */

import { decisionOf, defaultClaimCredit, maxClaimCredit, type ClaimPricing } from './claimValue';
import type { MessageKey } from './i18n';
import type { ClaimLine } from './marketReturns';

export type DecisionDraft = {
  /** The quantity as typed, so the field can be empty while editing. */
  qtyText: string;
  qty: number;
  /** Cents. */
  credit: number;
};

type Pricing = (productId: string) => ClaimPricing;

/** A line approved for `qty` units at the default credit. */
export function draftFor(line: ClaimLine, qty: number, pricing: ClaimPricing): DecisionDraft {
  return {
    qtyText: String(qty),
    qty,
    credit: defaultClaimCredit(Math.min(qty, line.qty), line.unitCost, pricing),
  };
}

/** Every line starts approved in full. */
export function decisionDrafts(lines: readonly ClaimLine[], pricing: Pricing): DecisionDraft[] {
  return lines.map((line) => draftFor(line, line.qty, pricing(line.productId)));
}

export type DecisionInput =
  | { ok: true; lines: { index: number; approvedQty: number; credit: number }[] }
  | { ok: false; error: MessageKey };

/** What the decide function is sent, or the message saying why it cannot be. */
export function decisionInput(
  lines: readonly ClaimLine[],
  drafts: readonly DecisionDraft[],
  note: string,
  pricing: Pricing,
): DecisionInput {
  const checks = [];
  for (const [index, line] of lines.entries()) {
    const draft = drafts[index];
    if (!draft || draft.qty > line.qty) {
      return { ok: false, error: 'marketReturns.error.badQuantity' };
    }
    const price = pricing(line.productId);
    if (draft.credit > maxClaimCredit(draft.qty, line.unitCost, price)) {
      return { ok: false, error: 'marketReturns.error.badClaimCredit' };
    }
    checks.push({
      qty: line.qty,
      approvedQty: draft.qty,
      credit: draft.credit,
      fullCredit: defaultClaimCredit(line.qty, line.unitCost, price),
    });
  }
  if (decisionOf(checks) !== 'approved' && note.trim() === '') {
    return { ok: false, error: 'marketReturns.error.noteRequired' };
  }
  return {
    ok: true,
    lines: drafts.map((draft, index) => ({
      index,
      approvedQty: draft.qty,
      credit: draft.credit,
    })),
  };
}
