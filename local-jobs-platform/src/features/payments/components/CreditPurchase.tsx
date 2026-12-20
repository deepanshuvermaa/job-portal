import React, { useState } from 'react';
import { Coins, CreditCard } from 'lucide-react';
import { Button, ErrorState, Skeleton, SkeletonList } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { formatINR } from '../../../shared/lib/format';
import { cheapestPerCredit, useCreditPacks, useCredits, usePurchase } from '../api';
import { PackOption } from './PackOption';
import { notifyCreditsAdded, notifyPurchaseError } from '../notifyPurchase';

export const CreditBalance: React.FC = () => {
  const { t } = useI18n();
  const credits = useCredits();

  if (credits.isError) {
    return <ErrorState compact error={credits.error} title={t('payments.creditsError')} onRetry={() => credits.refetch()} />;
  }
  return (
    <div className="flex items-center gap-3 rounded-xl border border-primary-200 bg-primary-50 p-4">
      <div className="h-12 w-12 rounded-full bg-white flex items-center justify-center">
        <Coins className="h-6 w-6 text-primary-600" aria-hidden="true" />
      </div>
      <div>
        <p className="text-base text-gray-700">{t('payments.balance')}</p>
        {credits.isPending ? (
          <Skeleton className="h-7 w-24 mt-1" />
        ) : (
          <p className="text-2xl font-semibold text-gray-900" data-testid="credit-balance">
            {t('payments.creditsCount', { count: credits.data.credits_remaining })}
          </p>
        )}
      </div>
    </div>
  );
};

/** Pick a credit pack and pay for it through Razorpay. Prices come only from the server. */
export const CreditPurchase: React.FC = () => {
  const { t } = useI18n();
  const packs = useCreditPacks();
  const purchase = usePurchase();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selected = packs.data?.find((p) => p.id === selectedId) ?? packs.data?.[0];
  const bestId = packs.data ? cheapestPerCredit(packs.data) : null;

  const buy = () => {
    if (!selected) return;
    purchase.mutate(
      { purchase: { kind: 'pack', pack: selected }, description: t('payments.packLabel', { count: selected.credits }) },
      { onSuccess: (result) => notifyCreditsAdded(result.credits_added, t), onError: (error) => notifyPurchaseError(error, t) }
    );
  };

  return (
    <div>
      <CreditBalance />
      <section aria-labelledby="buy-credits" className="mt-6">
        <h2 id="buy-credits" className="text-lg font-semibold text-gray-900">
          {t('payments.buyTitle')}
        </h2>
        <p className="text-base text-gray-600 mb-4">{t('payments.buyHint')}</p>
        {packs.isPending && <SkeletonList count={2} />}
        {packs.isError && <ErrorState compact error={packs.error} title={t('payments.packsError')} onRetry={() => packs.refetch()} />}
        {packs.data && (
          <>
            <div role="radiogroup" aria-labelledby="buy-credits" className="grid gap-3 sm:grid-cols-2">
              {packs.data.map((pack) => (
                <PackOption
                  key={pack.id}
                  pack={pack}
                  checked={pack.id === selected?.id}
                  best={pack.id === bestId}
                  onSelect={() => setSelectedId(pack.id)}
                />
              ))}
            </div>
            {selected && (
              <Button
                size="xl"
                fullWidth
                className="mt-4"
                onClick={buy}
                loading={purchase.busy}
                icon={<CreditCard className="h-5 w-5" aria-hidden="true" />}
              >
                {purchase.busy ? t('payments.opening') : t('payments.buyPack', { price: formatINR(selected.price) })}
              </Button>
            )}
          </>
        )}
      </section>
    </div>
  );
};
