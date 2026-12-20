import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, Users } from 'lucide-react';
import { Button, Card, EmptyState, ErrorState, Input, SkeletonList } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { AdminPage } from '../components/AdminPage';
import { MIN_SEARCH_LENGTH, useUserSearch, type UserHit } from '../insight.api';

const UserRow: React.FC<{ user: UserHit }> = ({ user }) => {
  const { t } = useI18n();
  return (
    <Link to={`/admin/users/${user.id}`} className="block rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500">
      <Card hoverable>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-lg font-semibold text-gray-900">{user.name ?? t('adminUsers.unnamed')}</span>
          <span className="text-base text-gray-700">{user.phone}</span>
          <span className="rounded-full bg-gray-100 px-3 py-0.5 text-base font-medium text-gray-700">{user.role}</span>
          {user.deleted_at ? (
            <span className="rounded-full bg-red-50 px-3 py-0.5 text-base font-medium text-red-700">{t('adminUsers.deleted')}</span>
          ) : user.is_active === false ? (
            <span className="rounded-full bg-red-50 px-3 py-0.5 text-base font-medium text-red-700">{t('adminUsers.banned')}</span>
          ) : null}
        </div>
      </Card>
    </Link>
  );
};

export const AdminUsersPage: React.FC = () => {
  const { t } = useI18n();
  const [draft, setDraft] = useState('');
  const [term, setTerm] = useState('');
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const results = useUserSearch(term, includeDeleted);
  const hits = results.data?.pages.flat() ?? [];

  return (
    <AdminPage title={t('adminUsers.title')} subtitle={t('adminUsers.subtitle')}>
      <form
        className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          setTerm(draft.trim());
        }}
      >
        <Input label={t('adminUsers.searchLabel')} placeholder={t('adminUsers.searchPlaceholder')} value={draft} onChange={(e) => setDraft(e.target.value)} autoComplete="off" />
        <Button type="submit" className="shrink-0" icon={<Search className="h-4 w-4" aria-hidden="true" />}>{t('adminUsers.search')}</Button>
      </form>
      <label className="mb-4 flex min-h-[44px] items-center gap-3 text-base text-gray-800">
        <input type="checkbox" className="h-6 w-6 rounded border-gray-400" checked={includeDeleted} onChange={(e) => setIncludeDeleted(e.target.checked)} />
        {t('adminUsers.includeDeleted')}
      </label>
      <div className="space-y-3">
        {term.length < MIN_SEARCH_LENGTH && <EmptyState icon={Users} title={t('adminUsers.start')} description={t('adminUsers.searchPlaceholder')} />}
        {results.isFetching && !results.isFetchingNextPage && <SkeletonList count={3} />}
        {results.isError && <ErrorState error={results.error} title={t('adminUsers.loadError')} onRetry={() => results.refetch()} />}
        {results.isSuccess && hits.length === 0 && <EmptyState icon={Users} title={t('adminUsers.empty')} description={t('adminUsers.emptyHint')} />}
        {hits.map((user) => <UserRow key={user.id} user={user} />)}
        {results.hasNextPage && (
          <div className="text-center">
            <Button variant="outline" loading={results.isFetchingNextPage} onClick={() => results.fetchNextPage()}>{t('adminUsers.loadMore')}</Button>
          </div>
        )}
      </div>
    </AdminPage>
  );
};
