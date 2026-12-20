import { GST_RATE_PERCENT } from '../../domain/constants';

export interface TaxSplit {
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
}

/**
 * Splits a GST-inclusive amount (integer paise) into taxable value and tax. The tax is rounded
 * half-up once on the whole amount; CGST takes the floor half and SGST the rest, so the parts
 * always add up to the total exactly.
 */
export function splitInclusiveGst(totalPaise: number, intraState: boolean, ratePercent = GST_RATE_PERCENT): TaxSplit {
  if (!Number.isSafeInteger(totalPaise) || totalPaise < 0) throw new RangeError('totalPaise must be a non-negative integer');
  const divisor = 100 + ratePercent;
  const taxPaise = Math.floor((totalPaise * ratePercent * 2 + divisor) / (divisor * 2));
  const taxablePaise = totalPaise - taxPaise;
  if (!intraState) return { taxablePaise, cgstPaise: 0, sgstPaise: 0, igstPaise: taxPaise, totalPaise };
  const cgstPaise = Math.floor(taxPaise / 2);
  return { taxablePaise, cgstPaise, sgstPaise: taxPaise - cgstPaise, igstPaise: 0, totalPaise };
}

const normalise = (state: string) => state.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * CGST+SGST when the buyer is in the seller's state. A buyer with no state on file is treated as
 * local: with no recipient address, the place of supply is the supplier's location.
 */
export function isIntraState(buyerState: string | null | undefined, sellerState: string): boolean {
  if (!buyerState?.trim()) return true;
  return normalise(buyerState) === normalise(sellerState);
}
