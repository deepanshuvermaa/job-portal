import React, { Suspense, useCallback, useState } from 'react';
import { ConfirmDialog } from './ConfirmDialog';
import { ConfirmContext, type ConfirmOptions } from './useConfirm';

interface Pending {
  options: ConfirmOptions;
  resolve: (confirmed: boolean) => void;
}

export const ConfirmProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [pending, setPending] = useState<Pending | null>(null);

  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        setPending({ options, resolve });
      }),
    []
  );

  const settle = (confirmed: boolean) => {
    pending?.resolve(confirmed);
    setPending(null);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {/*
        The dialog reads the dictionary even while closed. This provider sits above every Suspense boundary
        (main.tsx), so without its own boundary the whole app, landing included, would wait for the
        dictionary download before painting anything.
      */}
      <Suspense fallback={null}>
        <ConfirmDialog
          open={pending !== null}
          title={pending?.options.title ?? ''}
          message={pending?.options.message}
          confirmLabel={pending?.options.confirmLabel}
          cancelLabel={pending?.options.cancelLabel}
          tone={pending?.options.tone}
          onConfirm={() => settle(true)}
          onCancel={() => settle(false)}
        />
      </Suspense>
    </ConfirmContext.Provider>
  );
};
