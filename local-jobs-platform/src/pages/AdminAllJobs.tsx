import React from 'react';
import { Plus } from 'lucide-react';
import { ButtonLink } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { AdminPage } from '../features/admin/components/AdminPage';
import { AdminJobsList } from '../features/admin/components/AdminJobsList';

export const AdminAllJobs: React.FC = () => {
  const { t } = useI18n();
  return (
    <AdminPage
      title={t('adminJobs.title')}
      actions={
        <ButtonLink to="/admin/jobs/new" size="sm" icon={<Plus className="h-4 w-4" aria-hidden="true" />}>
          {t('adminOverview.postForEmployer')}
        </ButtonLink>
      }
    >
      <AdminJobsList />
    </AdminPage>
  );
};
