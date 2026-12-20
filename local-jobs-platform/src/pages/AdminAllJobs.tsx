import React from 'react';
import { useI18n } from '../shared/lib/i18n';
import { AdminPage } from '../features/admin/components/AdminPage';
import { AdminJobsList } from '../features/admin/components/AdminJobsList';

export const AdminAllJobs: React.FC = () => {
  const { t } = useI18n();
  return (
    <AdminPage title={t('adminJobs.title')}>
      <AdminJobsList />
    </AdminPage>
  );
};
