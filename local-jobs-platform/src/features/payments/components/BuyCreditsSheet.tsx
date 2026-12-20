import React, { useState } from 'react';
import { CreditCard } from 'lucide-react';
import { Button, ErrorState, Modal, SkeletonList } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { formatINR } from '../../../shared/lib/format';
import { cheapestPerCredit, useCreditPacks, usePurchase } from '../api';
import { notifyCreditsAdded, notifyPurchaseError } from '../notifyPurchase';
import { PackOption } from './PackOption';

interface BuyCreditsSheetProps {
  open: boolean;
  onClose: () => void;
  /** Called once the payment went through, so the action that needed credits can continue. */
  onPurchased: () => void;
}

/** A bottom sheet on phones: buy a pack without leaving the screen that ran out of credits. */
export const BuyCreditsSheet: React.FC<BuyCreditsSheetProps> = ({ open, onClose, onPurchased }) => {
  const { t } = useI18n();
  const packs = useCreditPacks();
  const purchase = usePurchase();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = packs.data?.find((p) => p.id === selectedId) ?? packs.data?.[0];
  const bestId = packs.data ? cheapestPerCredit(packs.data) : null;

  const pay = () => {
    if (!selected) return;
    purchase.mutate(
      { purchase: { kind: 'pack', pack: selected }, description: t('payments.packLabel', { count: selected.credits }) },
      {
        onSuccess: (result) => {
          notifyCreditsAdded(result.credits_added, t);
          onPurchased();
        },
        onError: (error) => notifyPurchaseError(error, t),
      }
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      dismissible={!purchase.busy}
      title={t('payments.sheetTitle')}
      description={t('payments.sheetHint')}
      footer={
        <Button size="xl" fullWidth onClick={pay} loading={purchase.busy} icon={<CreditCard className="h-5 w-5" aria-hidden="true" />}>
          {selected ? t('payments.buyPack', { price: formatINR(selected.price) }) : t('payments.sheetLoading')}
        </Button>
      }
    >
      {packs.isPending && <SkeletonList count={2} />}
      {packs.isError && <ErrorState compact error={packs.error} title={t('payments.packsError')} onRetry={() => packs.refetch()} />}
      {packs.data && (
        <div role="radiogroup" aria-label={t('payments.buyTitle')} className="grid gap-3">
          {packs.data.map((pack) => (
            <PackOption key={pack.id} pack={pack} checked={pack.id === selected?.id} best={pack.id === bestId} onSelect={() => setSelectedId(pack.id)} />
          ))}
        </div>
      )}
    </Modal>
  );
};
