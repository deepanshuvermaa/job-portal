import React from 'react';
import { Link } from 'react-router-dom';
import { cn } from '../../shared/lib/cn';
import { CityArt } from '../../features/cities/CityArtImage';
import { fill, kindJobs, kindName, useLandingStrings } from '../../features/landing/strings';
import { listingPath } from '../../features/seo/paths';
import { ART_STRIP_CITIES, FEATURED_CITIES, MORE_CITIES, POPULAR_SEARCHES } from '../../features/seo/places';
import { JOB_CATEGORIES } from '../../utils/constants';
import type { Language } from '../../types';

interface SEOFooterProps {
  /** On a city's pages: that city's picture opens the footer instead of the strip of cities. */
  city?: { slug: string; name: string };
}

interface FooterLink {
  label: string;
  to: string;
}

const LINK = 'flex min-h-[44px] items-center text-base text-gray-300 underline-offset-4 hover:text-white hover:underline';

const LinkGroup: React.FC<{ title: string; links: FooterLink[]; twoColumns?: boolean }> = ({ title, links, twoColumns }) => (
  <div>
    <h2 className="mb-3 text-base font-semibold text-white">{title}</h2>
    <ul className={twoColumns ? 'grid grid-cols-2 gap-x-4' : undefined}>
      {links.map((link) => (
        <li key={link.to} className="min-w-0">
          <Link to={link.to} className={LINK}>
            {link.label}
          </Link>
        </li>
      ))}
    </ul>
  </div>
);

/** One wide picture of the page's city, captioned with a link to all its jobs. */
const CityBanner: React.FC<{ lang: Language; city: { slug: string; name: string }; caption: string }> = ({ lang, city, caption }) => (
  <Link to={listingPath(lang, { city: city.slug })} className="group relative block aspect-[16/9] overflow-hidden sm:aspect-[21/9] lg:aspect-[3/1]">
    <CityArt city={city.slug} sizes="100vw" className="transition-transform duration-500 group-hover:scale-[1.02]" />
    <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-gray-950/90 to-transparent px-4 pb-4 pt-16 sm:px-6">
      <span className="mx-auto block max-w-6xl text-xl font-semibold text-white sm:text-2xl">{caption}</span>
    </span>
  </Link>
);

/** Pictures of more cities; a swipeable row on phones. Each opens that city's jobs. */
const ArtStrip: React.FC<{ lang: Language; title: string }> = ({ lang, title }) => (
  <div className="mx-auto max-w-6xl px-4 pt-12 sm:px-6">
    <h2 className="mb-4 text-base font-semibold text-white">{title}</h2>
    <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-4 sm:overflow-visible sm:px-0 lg:grid-cols-6">
      {ART_STRIP_CITIES.map((place, i) => (
        // Full rows only: all of them in the phone's swipe row, 2 rows of 4 on tablets, 1 row of 6 on desktops.
        <li key={place.slug} className={cn('w-40 shrink-0 snap-start sm:w-auto', i >= 8 ? 'sm:hidden' : i >= 6 && 'lg:hidden')}>
          <Link to={listingPath(lang, { city: place.slug })} className="group block overflow-hidden rounded-xl bg-gray-800 no-underline">
            <span className="block aspect-[4/3] overflow-hidden">
              <CityArt city={place.slug} sizes="(min-width: 1024px) 180px, 160px" decorative className="transition-transform duration-500 group-hover:scale-105" />
            </span>
            <span className="block truncate px-3 py-2 text-base font-semibold text-gray-100">{place[lang]}</span>
          </Link>
        </li>
      ))}
    </ul>
  </div>
);

/**
 * The public site's footer: city pictures, then link clusters to the city and work pages (what Job Hai–style
 * search pages live on), the job seeker and employer entry points and the policy pages.
 */
export const SEOFooter: React.FC<SEOFooterProps> = ({ city }) => {
  const { s, lang: current } = useLandingStrings();
  const f = s.footer;
  const cities = [...FEATURED_CITIES, ...MORE_CITIES].map((place) => ({
    label: place[current],
    to: listingPath(current, { city: place.slug }),
  }));
  const kinds = [...JOB_CATEGORIES.map((c) => c.value as string), 'part-time', 'fresher'].map((kind) => ({
    label: kindJobs(s, current, kind),
    to: listingPath(current, { kind }),
  }));
  const popular = POPULAR_SEARCHES.map(({ kind, city: place }) => ({
    label: fill(s.kinds.categoryJobsInCity, { category: kindName(current, kind), city: place[current] }),
    to: listingPath(current, { kind, city: place.slug }),
  }));
  const seekers: FooterLink[] = [
    { label: f.findJobs, to: '/jobs' },
    { label: f.createProfile, to: '/auth/phone?intent=worker' },
    { label: f.jobAlerts, to: '/auth/phone?intent=worker&next=%2Fworker%2Fjob-alerts' },
  ];
  const employers: FooterLink[] = [
    { label: f.postJob, to: '/auth/phone?intent=employer&next=%2Femployer%2Fpost-job' },
    { label: f.findWorkers, to: '/auth/phone?intent=employer&next=%2Femployer%2Fbrowse-workers' },
    { label: f.pricing, to: '/pricing' },
  ];
  const company: FooterLink[] = [
    { label: f.contact, to: '/contact' },
    { label: f.terms, to: '/terms' },
    { label: f.privacy, to: '/privacy' },
    { label: f.refund, to: '/refund-policy' },
    { label: f.grievance, to: '/grievance' },
  ];

  return (
    <footer lang={current} className="bg-gray-950 text-gray-300">
      {city ? (
        <CityBanner lang={current} city={city} caption={fill(f.cityBanner, { city: city.name })} />
      ) : (
        <ArtStrip lang={current} title={f.artTitle} />
      )}
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
          <LinkGroup title={f.byCity} links={cities} twoColumns />
          <LinkGroup title={f.byWork} links={kinds} twoColumns />
          <LinkGroup title={f.popular} links={popular} />
          <div className="grid gap-8">
            <LinkGroup title={f.seekers} links={seekers} />
            <LinkGroup title={f.employers} links={employers} />
          </div>
        </div>
        <div className="mt-12 flex flex-col gap-6 border-t border-gray-800 pt-8 md:flex-row md:items-start md:justify-between">
          <div>
            <p className="flex items-center gap-2 text-xl font-semibold text-white">
              <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" width={28} height={28} className="h-7 w-7" loading="lazy" />
              LocalJobs
            </p>
            <p className="mt-2 text-base text-gray-400">{f.tagline}</p>
            <p className="mt-1 text-base text-gray-400">{fill(f.copyright, { year: new Date().getFullYear() })}</p>
          </div>
          <ul className="flex flex-wrap gap-x-5 gap-y-1">
            {company.map((link) => (
              <li key={link.to}>
                <Link to={link.to} className={LINK}>
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </footer>
  );
};
