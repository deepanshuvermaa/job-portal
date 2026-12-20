import React from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { FileText, MapPin, Plus, Send, Trash2 } from 'lucide-react';
import { Button, ButtonLink, Card, EmptyState, ErrorState, PageHeader, SkeletonList, useConfirm } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { formatSalary } from '../shared/lib/format';
import { apiErrorMessage } from '../shared/lib/apiError';
import { useCreateJobFromTemplate, useDeleteJobTemplate, useJobTemplates, type JobTemplate } from '../features/employer/api';

export const JobTemplates: React.FC = () => {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const confirmAction = useConfirm();
  const templates = useJobTemplates();
  const remove = useDeleteJobTemplate();
  const createJob = useCreateJobFromTemplate();
  const list = templates.data ?? [];
  const onError = (error: unknown) => toast.error(apiErrorMessage(error, t));

  const deleteTemplate = async (template: JobTemplate) => {
    const ok = await confirmAction({
      title: t('jobTemplates.confirmDeleteTitle', { name: template.template_name }),
      message: t('jobTemplates.confirmDeleteBody'),
      confirmLabel: t('jobTemplates.delete'),
      tone: 'danger',
    });
    if (!ok) return;
    remove.mutate(template.id, { onSuccess: () => toast.success(t('jobTemplates.deleted')), onError });
  };

  const postFromTemplate = (template: JobTemplate) =>
    createJob.mutate(template.id, {
      onSuccess: () => {
        toast.success(t('jobTemplates.jobCreated'));
        navigate('/employer/jobs');
      },
      onError,
    });

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader
        title={t('jobTemplates.title')}
        subtitle={t('jobTemplates.subtitle')}
        backTo="/employer/jobs"
        actions={
          <ButtonLink to="/employer/post-job" size="sm" variant="outline" icon={<Plus className="h-4 w-4" aria-hidden="true" />}>
            {t('jobTemplates.newJob')}
          </ButtonLink>
        }
      />
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
        {templates.isPending && <SkeletonList count={2} />}
        {templates.isError && <ErrorState error={templates.error} title={t('jobTemplates.loadError')} onRetry={() => templates.refetch()} />}
        {templates.isSuccess && list.length === 0 && (
          <EmptyState icon={FileText} title={t('jobTemplates.empty')} description={t('jobTemplates.emptyHint')} action={{ label: t('jobTemplates.emptyAction'), to: '/employer/post-job' }} />
        )}
        {list.map((template) => {
          const busy = (remove.isPending && remove.variables === template.id) || (createJob.isPending && createJob.variables === template.id);
          return (
            <Card key={template.id}>
              <h2 className="text-lg font-semibold text-gray-900">{template.template_name}</h2>
              <p className="text-base font-medium text-gray-800">{template.title}</p>
              {template.description && <p className="mt-1 line-clamp-2 text-base text-gray-700">{template.description}</p>}
              <p className="mt-2 flex flex-wrap gap-x-3 text-base text-gray-700">
                {template.city && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-4 w-4" aria-hidden="true" />
                    {template.city}
                  </span>
                )}
                <span className="font-medium text-green-800">{formatSalary(template.salary_min, template.salary_max, template.salary_type, lang)}</span>
              </p>
              <div className="mt-3 flex flex-col gap-2 border-t border-gray-100 pt-3 sm:flex-row">
                <Button fullWidth loading={createJob.isPending && createJob.variables === template.id} disabled={busy} onClick={() => postFromTemplate(template)} icon={<Send className="h-5 w-5" aria-hidden="true" />}>
                  {t('jobTemplates.useTemplate')}
                </Button>
                <Button variant="ghost" fullWidth disabled={busy} onClick={() => deleteTemplate(template)} icon={<Trash2 className="h-5 w-5" aria-hidden="true" />}>
                  {t('jobTemplates.delete')}
                </Button>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
};
