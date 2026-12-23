import React from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, ChevronRight, Coins, Flag, KeyRound, LogOut, Pencil, ShieldCheck } from 'lucide-react';
import { useI18n } from '../../../shared/lib/i18n';

const ROWS = [
  { to: '/employer/pricing', key: 'employerProfile.menuPlans', icon: Coins },
  { to: '/employer/interviews', key: 'employerProfile.menuInterviews', icon: CalendarDays },
  { to: '/reports', key: 'employerProfile.menuReports', icon: Flag },
  { to: '/employer/profile/edit', key: 'employerProfile.menuEdit', icon: Pencil },
  { to: '/account/password', key: 'accountPassword.menuLabel', icon: KeyRound },
  { to: '/account', key: 'account.menuLabel', icon: ShieldCheck },
] as const;

const ROW_CLASS =
  'flex min-h-[56px] w-full items-center gap-3 px-4 text-left text-base font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500';

/** The Account tab's menu: everything an employer manages outside hiring, plus Logout (UX rule 9). */
export const AccountMenu: React.FC<{ onLogout: () => void }> = ({ onLogout }) => {
  const { t } = useI18n();
  return (
    <nav aria-label={t('employerProfile.title')} className="overflow-hidden rounded-xl border border-gray-200 bg-white">
      <ul className="divide-y divide-gray-100">
        {ROWS.map(({ to, key, icon: Icon }) => (
          <li key={to}>
            <Link to={to} className={`${ROW_CLASS} text-gray-900 hover:bg-gray-50`}>
              <Icon className="h-5 w-5 text-primary-600" aria-hidden="true" />
              <span className="flex-1">{t(key)}</span>
              <ChevronRight className="h-5 w-5 text-gray-500" aria-hidden="true" />
            </Link>
          </li>
        ))}
        <li>
          <button type="button" onClick={onLogout} className={`${ROW_CLASS} text-red-700 hover:bg-red-50`}>
            <LogOut className="h-5 w-5" aria-hidden="true" />
            {t('employerProfile.logout')}
          </button>
        </li>
      </ul>
    </nav>
  );
};
