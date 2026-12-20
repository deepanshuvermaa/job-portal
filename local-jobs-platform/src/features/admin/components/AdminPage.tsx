import React from 'react';
import { PageHeader } from '../../../shared/ui';

/** Page frame for every admin screen: leaves room for the desktop sidebar and uses the shared header. */
export const AdminPage: React.FC<{ title: string; subtitle?: string; actions?: React.ReactNode; children: React.ReactNode }> = ({ title, subtitle, actions, children }) => (
  <div className="min-h-screen bg-gray-50 pb-8 lg:pl-60">
    <PageHeader title={title} subtitle={subtitle} showBack={false} actions={actions} />
    <main className="mx-auto max-w-5xl px-4 py-5 sm:px-6">{children}</main>
  </div>
);
