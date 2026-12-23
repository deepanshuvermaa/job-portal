import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import {
  ArrowRight, BadgeCheck, Bike, Car, ChefHat, Check, Factory, FileX, HandHelping, IndianRupee, Languages, LockKeyhole,
  MapPin, PhoneCall, ShieldAlert, ShieldCheck, ShowerHead, SprayCan, Store, UtensilsCrossed, Wrench, Zap,
} from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { roleHome } from '../shared/lib/routes';
import { Button, ButtonLink, Input, VoiceSearchButton } from '../shared/ui';
import CityAutocomplete from '../components/shared/CityAutocomplete';
import { PublicHeader } from '../components/landing/PublicHeader';
import { SEOFooter } from '../components/landing/SEOFooter';
import { FAQSection } from '../components/landing/FAQSection';
import { TestimonialsSection } from '../components/landing/TestimonialsSection';
import { CityArt } from '../features/cities/CityArtImage';
import { useOpenJobsCount } from '../features/auth/api';
import { fill, kindJobs, useLandingStrings, type LandingStrings } from '../features/landing/strings';
import { listingPath } from '../features/seo/paths';
import { FEATURED_CITIES } from '../features/seo/places';
import type { JobCategory, Language } from '../types';

const KIND_ICONS: Record<JobCategory, LucideIcon> = {
  driver: Car,
  delivery: Bike,
  helper: HandHelping,
  cook: ChefHat,
  security: ShieldCheck,
  sales: Store,
  waiter: UtensilsCrossed,
  cleaner: SprayCan,
  'factory-worker': Factory,
  electrician: Zap,
  plumber: ShowerHead,
  mechanic: Wrench,
};
const KINDS = Object.keys(KIND_ICONS) as JobCategory[];
const POPULAR_KINDS = ['driver', 'delivery', 'part-time', 'fresher', 'helper', 'cook'];
const TRUST_ICONS: LucideIcon[] = [IndianRupee, PhoneCall, FileX];
const WHY_ICONS: LucideIcon[] = [MapPin, LockKeyhole, BadgeCheck, Languages];
const POST_JOB = '/auth/phone?intent=employer&next=%2Femployer%2Fpost-job';

const SectionTitle: React.FC<{ id: string; title: string; subtitle?: string }> = ({ id, title, subtitle }) => (
  <div className="max-w-2xl">
    <h2 id={id} className="text-3xl font-semibold tracking-tight text-gray-900 sm:text-4xl">{title}</h2>
    {subtitle && <p className="mt-2 text-lg text-gray-600">{subtitle}</p>}
  </div>
);

const Hero: React.FC<{ s: LandingStrings; lang: Language }> = ({ s, lang }) => {
  const navigate = useNavigate();
  const { data: openJobs } = useOpenJobsCount({ desktopOnly: false });
  const [keyword, setKeyword] = useState('');
  const [city, setCity] = useState('');

  const search = (event: React.FormEvent) => {
    event.preventDefault();
    const params = new URLSearchParams();
    if (keyword.trim()) params.set('keyword', keyword.trim());
    if (city.trim()) params.set('city', city.trim());
    const query = params.toString();
    navigate(query ? `/jobs?${query}` : '/jobs');
  };

  return (
    <section aria-labelledby="hero-title" className="bg-gradient-to-b from-primary-50 via-white to-white">
      <div className="mx-auto grid max-w-6xl items-center gap-6 px-4 pb-12 pt-4 sm:px-6 sm:pt-8 lg:grid-cols-[1fr_1.05fr] lg:gap-12 lg:pb-16 lg:pt-12">
        <div className="overflow-hidden rounded-2xl shadow-lg ring-1 ring-black/5 aspect-[2/1] sm:aspect-[16/9] sm:rounded-3xl lg:order-2">
          <CityArt city="lucknow" priority sizes="(min-width: 1152px) 560px, (min-width: 1024px) 50vw, 100vw" />
        </div>
        <div className="min-w-0 lg:order-1">
          <h1 id="hero-title" className="text-3xl font-semibold leading-tight tracking-tight text-gray-900 sm:text-5xl">
            {s.hero.title}
          </h1>
          <p className="mt-3 text-lg leading-relaxed text-gray-700 sm:text-xl">{s.hero.subtitle}</p>
          {openJobs != null && (
            <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-green-50 px-3 py-1.5 text-base font-semibold text-green-800 ring-1 ring-green-200">
              <span className="h-2 w-2 rounded-full bg-green-500" aria-hidden="true" />
              {fill(s.hero.liveJobs, { count: openJobs.toLocaleString('en-IN') })}
            </p>
          )}
          <form role="search" onSubmit={search} className="mt-6 grid gap-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-lg sm:grid-cols-2 sm:p-5">
            <Input
              id="hero-keyword"
              label={s.hero.what}
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              trailing={<VoiceSearchButton lang={lang} label={s.hero.speak} onText={setKeyword} />}
              placeholder={s.hero.whatPlaceholder}
              enterKeyHint="search"
              maxLength={100}
            />
            <div className="flex flex-col gap-1">
              <label htmlFor="hero-city" className="text-base font-semibold text-gray-800">{s.hero.where}</label>
              <CityAutocomplete id="hero-city" value={city} onChange={setCity} placeholder={s.hero.wherePlaceholder} className="min-h-[48px]" />
            </div>
            <Button type="submit" size="lg" fullWidth className="sm:col-span-2">
              {s.hero.search}
              <ArrowRight className="h-5 w-5" aria-hidden="true" />
            </Button>
          </form>
          <div className="mt-5">
            <p className="text-base font-semibold text-gray-700">{s.hero.popular}</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {POPULAR_KINDS.map((kind) => (
                <li key={kind}>
                  <Link
                    to={listingPath(lang, { kind })}
                    className="inline-flex min-h-[44px] items-center rounded-full border border-gray-300 bg-white px-4 text-base font-semibold text-gray-800 no-underline hover:border-primary-400 hover:text-primary-700"
                  >
                    {kindJobs(s, lang, kind)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <Link to={POST_JOB} className="mt-6 inline-flex min-h-[44px] items-center gap-2 text-base font-semibold text-primary-700 underline-offset-4 hover:underline">
            {s.hero.hiring}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
};

const Steps: React.FC<{ title: string; steps: LandingStrings['how']['seekerSteps']; children: React.ReactNode }> = ({ title, steps, children }) => (
  <div className="flex flex-col rounded-2xl border border-gray-200 bg-white p-6 sm:p-8">
    <h3 className="text-xl font-semibold text-gray-900">{title}</h3>
    <ol className="mt-6 flex-1 space-y-6">
      {steps.map((step, i) => (
        <li key={step.title} className="flex gap-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-600 text-lg font-semibold text-white" aria-hidden="true">
            {i + 1}
          </span>
          <span className="min-w-0">
            <span className="block text-lg font-semibold text-gray-900">{step.title}</span>
            <span className="mt-1 block text-base text-gray-600">{step.text}</span>
          </span>
        </li>
      ))}
    </ol>
    <div className="mt-8">{children}</div>
  </div>
);

/**
 * The public front door. Everything is in the chosen language (Hindi by default), and every number or promise is
 * real: the open-jobs count only when it is large and quick, testimonials only when the team has added real ones.
 */
export const LandingPage: React.FC = () => {
  const navigate = useNavigate();
  const { s, lang } = useLandingStrings();
  const user = useAuthStore((state) => (state.isAuthenticated ? state.user : null));

  useEffect(() => {
    if (user) navigate(roleHome(user.role), { replace: true });
  }, [user, navigate]);

  return (
    <div className="min-h-screen bg-white text-gray-900">
      <PublicHeader />
      <main>
        <Hero s={s} lang={lang} />

        <div className="border-y border-gray-200 bg-white py-8">
          <ul className="mx-auto grid max-w-6xl gap-6 px-4 sm:px-6 md:grid-cols-3">
            {s.trust.map((item, i) => {
              const Icon = TRUST_ICONS[i];
              return (
                <li key={item.title} className="flex gap-4">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-green-50 text-green-700">
                    <Icon className="h-6 w-6" aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-lg font-semibold text-gray-900">{item.title}</span>
                    <span className="block text-base text-gray-600">{item.text}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        <section aria-labelledby="kinds-title" className="py-14 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <SectionTitle id="kinds-title" title={s.categories.title} subtitle={s.categories.subtitle} />
            <ul className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
              {KINDS.map((kind) => {
                const Icon = KIND_ICONS[kind];
                return (
                  <li key={kind}>
                    <Link
                      to={listingPath(lang, { kind })}
                      className="flex h-full flex-col gap-3 rounded-2xl border border-gray-200 bg-white p-4 no-underline transition-shadow hover:border-primary-300 hover:shadow-md sm:flex-row sm:items-center"
                    >
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary-50 text-primary-700">
                        <Icon className="h-6 w-6" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 text-base font-semibold text-gray-900">{kindJobs(s, lang, kind)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        <section aria-labelledby="cities-title" className="bg-gray-50 py-14 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <SectionTitle id="cities-title" title={s.cities.title} subtitle={s.cities.subtitle} />
            <ul className="mt-8 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
              {FEATURED_CITIES.map((place) => (
                <li key={place.slug}>
                  <Link
                    to={listingPath(lang, { city: place.slug })}
                    className="group block h-full overflow-hidden rounded-2xl border border-gray-200 bg-white no-underline transition-shadow hover:shadow-lg"
                  >
                    <span className="block aspect-[4/3] overflow-hidden bg-gray-100">
                      <CityArt
                        city={place.slug}
                        decorative
                        sizes="(min-width: 1152px) 270px, (min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw"
                        className="transition-transform duration-500 group-hover:scale-105"
                      />
                    </span>
                    <span className="flex items-center justify-between gap-2 px-3 py-3 sm:px-4">
                      <span className="min-w-0">
                        <span className="block truncate text-lg font-semibold text-gray-900">{place[lang]}</span>
                        <span className="block text-base text-gray-600">{fill(s.cities.cityJobs, { city: place[lang] })}</span>
                      </span>
                      <ArrowRight className="h-5 w-5 shrink-0 text-primary-600" aria-hidden="true" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <div className="mt-8 text-center">
              <ButtonLink to="/jobs" variant="outline" size="lg">
                {s.cities.allCities}
              </ButtonLink>
            </div>
          </div>
        </section>

        <section aria-labelledby="how-title" className="py-14 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <SectionTitle id="how-title" title={s.how.title} />
            <div className="mt-8 grid gap-6 lg:grid-cols-2">
              <Steps title={s.how.seekers} steps={s.how.seekerSteps}>
                <ButtonLink to="/jobs" size="lg" fullWidth>{s.cta.findJobs}</ButtonLink>
              </Steps>
              <Steps title={s.how.employers} steps={s.how.employerSteps}>
                <ButtonLink to={POST_JOB} variant="secondary" size="lg" fullWidth>{s.employers.post}</ButtonLink>
              </Steps>
            </div>
          </div>
        </section>

        <section aria-labelledby="why-title" className="bg-gray-50 py-14 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <SectionTitle id="why-title" title={s.why.title} />
            <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {s.why.items.map((item, i) => {
                const Icon = WHY_ICONS[i];
                return (
                  <li key={item.title} className="rounded-2xl border border-gray-200 bg-white p-6">
                    <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary-50 text-primary-700">
                      <Icon className="h-6 w-6" aria-hidden="true" />
                    </span>
                    <h3 className="mt-4 text-lg font-semibold text-gray-900">{item.title}</h3>
                    <p className="mt-1 text-base text-gray-600">{item.text}</p>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        <section aria-labelledby="employers-title" className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
          <div className="rounded-3xl bg-primary-700 px-6 py-10 text-white sm:px-10 sm:py-14 lg:flex lg:items-center lg:justify-between lg:gap-12">
            <div className="max-w-2xl">
              <h2 id="employers-title" className="text-3xl font-semibold tracking-tight sm:text-4xl">{s.employers.title}</h2>
              <p className="mt-3 text-lg text-primary-100">{s.employers.text}</p>
              <ul className="mt-6 space-y-3">
                {s.employers.points.map((point) => (
                  <li key={point} className="flex items-start gap-3 text-lg font-semibold">
                    <Check className="mt-1 h-5 w-5 shrink-0 text-green-300" aria-hidden="true" />
                    {point}
                  </li>
                ))}
              </ul>
            </div>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row lg:mt-0 lg:flex-col">
              <Link to={POST_JOB} className="inline-flex min-h-[56px] items-center justify-center gap-2 rounded-xl bg-white px-8 text-lg font-semibold text-primary-700 no-underline hover:bg-primary-50">
                {s.employers.post}
                <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </Link>
              <Link to="/pricing" className="inline-flex min-h-[56px] items-center justify-center rounded-xl border-2 border-white/60 px-8 text-lg font-semibold text-white no-underline hover:bg-white/10">
                {s.employers.pricing}
              </Link>
            </div>
          </div>
        </section>

        <section aria-labelledby="safety-title" className="mx-auto max-w-6xl px-4 pb-14 sm:px-6 sm:pb-20">
          <div className="rounded-3xl border border-amber-200 bg-amber-50 px-6 py-8 sm:px-10 sm:py-10">
            <h2 id="safety-title" className="flex items-center gap-3 text-2xl font-semibold text-gray-900 sm:text-3xl">
              <ShieldAlert className="h-8 w-8 shrink-0 text-amber-700" aria-hidden="true" />
              {s.safety.title}
            </h2>
            <ul className="mt-6 grid gap-4 md:grid-cols-2">
              {s.safety.tips.map((tip) => (
                <li key={tip} className="flex items-start gap-3 text-base text-gray-800 sm:text-lg">
                  <Check className="mt-1 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
                  {tip}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <TestimonialsSection title={s.testimonials.title} lang={lang} />

        <FAQSection title={s.faq.title} items={s.faq.items} />

        <section aria-labelledby="cta-title" className="bg-primary-50 px-4 py-14 text-center sm:px-6 sm:py-20">
          <div className="mx-auto max-w-2xl">
            <h2 id="cta-title" className="text-3xl font-semibold tracking-tight text-gray-900 sm:text-4xl">{s.cta.title}</h2>
            <p className="mt-3 text-lg text-gray-700">{s.cta.text}</p>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <ButtonLink to="/jobs" size="lg">{s.cta.findJobs}</ButtonLink>
              <ButtonLink to={POST_JOB} variant="secondary" size="lg">{s.cta.postJob}</ButtonLink>
            </div>
          </div>
        </section>
      </main>
      <SEOFooter />
    </div>
  );
};
