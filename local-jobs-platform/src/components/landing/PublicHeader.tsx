import React from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Languages } from 'lucide-react';
import { switchLanguage } from '../../shared/lib/i18n';
import { roleHome } from '../../shared/lib/routes';
import { ButtonLink, buttonClasses } from '../../shared/ui';
import { useAuthStore } from '../../store/authStore';
import { useLandingStrings } from '../../features/landing/strings';
import type { Language } from '../../types';

interface PublicHeaderProps {
  /** Same page in the other language. When given, the language switch is a link there instead of a setting. */
  alternatePath?: string;
}

const NAV_LINK = 'inline-flex min-h-[44px] items-center rounded-lg px-3 text-base font-semibold text-gray-700 hover:bg-gray-100 hover:text-gray-900 no-underline';

/** The public site's top bar: brand, two links, the language switch and Login (or the dashboard when signed in). */
export const PublicHeader: React.FC<PublicHeaderProps> = ({ alternatePath }) => {
  const { s, lang: current } = useLandingStrings();
  const user = useAuthStore((state) => (state.isAuthenticated ? state.user : null));
  const other: Language = current === 'hi' ? 'en' : 'hi';
  // Tighter on phones so brand, switch and Login fit a 360 px screen in both languages.
  const tight = '!px-3 sm:!px-4';
  const switchClass = `${buttonClasses({ variant: 'ghost', size: 'sm' })} ${tight}`;
  const switchLabel = (
    <>
      <Languages className="hidden h-5 w-5 shrink-0 sm:block" aria-hidden="true" />
      <span lang={other}>{s.header.switchTo}</span>
    </>
  );

  return (
    <header className="sticky top-0 z-30 border-b border-gray-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-1 px-4 sm:gap-2 sm:px-6">
        <Link to="/" className="mr-auto flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg text-lg font-semibold sm:text-xl text-gray-900 no-underline">
          <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" width={32} height={32} className="h-8 w-8" />
          LocalJobs
        </Link>
        <nav className="hidden items-center gap-1 md:flex">
          <Link to="/jobs" className={NAV_LINK}>{s.header.findJobs}</Link>
          <Link to="/pricing" className={NAV_LINK}>{s.header.employers}</Link>
        </nav>
        {alternatePath ? (
          <Link to={alternatePath} hrefLang={other} title={s.header.switchToHint} className={switchClass}>
            {switchLabel}
          </Link>
        ) : (
          <button
            type="button"
            title={s.header.switchToHint}
            onClick={() => switchLanguage(other).catch(() => toast.error(s.header.switchFailed))}
            className={switchClass}
          >
            {switchLabel}
          </button>
        )}
        {user ? (
          <ButtonLink to={roleHome(user.role)} size="sm" className={tight}>{s.header.myAccount}</ButtonLink>
        ) : (
          <ButtonLink to="/auth/phone" size="sm" className={tight}>{s.header.login}</ButtonLink>
        )}
      </div>
    </header>
  );
};
