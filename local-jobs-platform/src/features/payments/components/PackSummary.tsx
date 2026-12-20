import React from 'react';
import { useI18n } from '../../../shared/lib/i18n';
import { formatINR } from '../../../shared/lib/format';
import type { CreditPack } from '../api';

/** What a pack is and costs, with no way to buy it: the checkout option and the public price list both show this. */
export const PackSummary: React.FC<{ pack: CreditPack; best: boolean }> = ({ pack, best }) => {
  const { t } = useI18n();
  return (
    <>
      <span>
        <span className="block text-lg font-semibold text-gray-900">{t('payments.packLabel', { count: pack.credits })}</span>
        <span className="block text-base text-gray-600">{t('payments.perCredit', { price: `₹${pack.per_credit}` })}</span>
      </span>
      <span className="text-right">
        <span className="block text-lg font-semibold text-gray-900">{formatINR(pack.price)}</span>
        {best && <span className="block text-base font-medium text-green-700">{t('payments.bestValue')}</span>}
      </span>
    </>
  );
};
