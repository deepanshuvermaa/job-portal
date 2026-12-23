import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ArrowRight, Languages, Search, Users } from 'lucide-react';
import { switchLanguage } from '../../shared/lib/i18n';
import CityAutocomplete from '../shared/CityAutocomplete';
import type { LandingStrings } from '../../features/landing/strings';
import { JOB_CATEGORIES } from '../../utils/constants';
import type { Language } from '../../types';

/**
 * The launch hero, kept as designed: a full-screen video with the brand bar, and one panel for each side of the
 * market. Labels are for screen readers (the panels show placeholders); someone who asked for less motion gets the
 * still poster. The language switch is new: the rest of this page follows the chosen language.
 */
export const LaunchHero: React.FC<{ s: LandingStrings; lang: Language }> = ({ s, lang }) => {
  const navigate = useNavigate();
  const [videoLoaded, setVideoLoaded] = useState(false);
  const [still] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  const other: Language = lang === 'hi' ? 'en' : 'hi';

  // Dual-intent hero state
  const [jobKeyword, setJobKeyword] = useState('');
  const [jobCity, setJobCity] = useState('');
  const [hireJobType, setHireJobType] = useState('');
  const [hireCity, setHireCity] = useState('');

  return (
    <section className="relative min-h-screen text-white">
      {/* Gradient fallback (always visible until video loads) */}
      <div className="absolute inset-0 bg-gradient-to-br from-blue-800 via-blue-900 to-indigo-900 z-0" />

      {/* Video background */}
      <video
        autoPlay={!still}
        loop
        muted
        playsInline
        aria-hidden="true"
        poster={`${import.meta.env.BASE_URL}bgposter.jpg`}
        onCanPlay={() => setVideoLoaded(true)}
        className={`absolute inset-0 w-full h-full object-cover z-[1] transition-opacity duration-1000 ${videoLoaded ? 'opacity-100' : 'opacity-0'}`}
        src={`${import.meta.env.BASE_URL}bgvideo.mp4`}
      />

      {/* Subtle gradient for text readability */}
      <div className="absolute inset-0 z-[2] bg-gradient-to-t from-black/60 via-black/20 to-transparent" />

      {/* Navbar */}
      <div className="relative z-20 px-4 sm:px-6 md:px-12 lg:px-16 pt-4 sm:pt-6">
        <div className="liquid-glass rounded-xl px-4 py-3 flex items-center justify-between">
          <span className="text-2xl sm:text-3xl font-bold tracking-tight">LocalJobs</span>
          <div className="flex items-center gap-1 sm:gap-2">
            <button
              type="button"
              title={s.header.switchToHint}
              onClick={() => switchLanguage(other).catch(() => toast.error(s.header.switchFailed))}
              className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center gap-2 rounded-lg px-2 sm:px-4 text-base sm:text-lg font-semibold text-white hover:bg-white/10 transition-colors"
            >
              <Languages className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span lang={other} className="sr-only sm:not-sr-only">{s.header.switchTo}</span>
            </button>
            <button
              onClick={() => navigate('/auth/phone')}
              className="bg-white text-black px-5 sm:px-8 py-2.5 sm:py-3 rounded-lg text-base sm:text-lg font-bold hover:bg-gray-100 transition-colors min-h-[48px]"
            >
              लॉगिन करें
            </button>
          </div>
        </div>
      </div>

      {/* Hero content — dual intent */}
      <div className="relative z-10 min-h-screen flex flex-col justify-center px-4 sm:px-6 md:px-12 lg:px-16 py-8 sm:py-12 lg:py-16">
        <div className="max-w-5xl mx-auto w-full">
          {/* Tagline */}
          <h1 className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-bold leading-tight mb-2 text-center" style={{ letterSpacing: '-0.02em' }}>
            LocalJobs
          </h1>
          <p className="text-xl sm:text-2xl md:text-3xl text-white/80 mb-8 sm:mb-12 text-center font-light">
            apne shahar mein naukri paaye
          </p>

          {/* Dual panels */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 mb-8">
            {/* Left panel: Find a Job */}
            <div className="backdrop-blur-md bg-white/10 border border-white/20 rounded-2xl p-5 sm:p-7">
              <div className="flex items-center gap-3 mb-5">
                <Search className="w-7 h-7 text-white" aria-hidden="true" />
                <div>
                  <h2 className="text-xl sm:text-2xl font-bold">NAUKRI KHOJEIN</h2>
                  <p className="text-base text-white/70">Find a Job</p>
                </div>
              </div>
              <div className="space-y-3">
                <label htmlFor="hero-job-keyword" className="sr-only">Job or skill / काम</label>
                <input
                  id="hero-job-keyword"
                  type="text"
                  value={jobKeyword}
                  onChange={(e) => setJobKeyword(e.target.value)}
                  placeholder="e.g., Delivery Boy, Driver, Cook"
                  className="w-full px-4 py-3 rounded-lg bg-white/10 border border-white/20 text-white placeholder-white/50 focus:outline-none focus:ring-2 focus:ring-white/40 text-base"
                />
                <label htmlFor="hero-job-city" className="sr-only">City / शहर</label>
                <CityAutocomplete
                  id="hero-job-city"
                  value={jobCity}
                  onChange={setJobCity}
                  placeholder="City / शहर"
                  className="!bg-white/10 !border-white/20 !text-white !placeholder-white/50"
                />
                <button
                  onClick={() => navigate(`/jobs?keyword=${encodeURIComponent(jobKeyword)}&city=${encodeURIComponent(jobCity)}`)}
                  className="w-full bg-white text-blue-700 px-6 py-3 rounded-lg font-bold text-lg hover:bg-gray-100 transition-colors min-h-[48px] flex items-center justify-center gap-2"
                >
                  Search Jobs / नौकरी खोजें
                  <ArrowRight className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Right panel: Find Workers */}
            <div className="backdrop-blur-md bg-white/10 border border-white/20 rounded-2xl p-5 sm:p-7">
              <div className="flex items-center gap-3 mb-5">
                <Users className="w-7 h-7 text-white" aria-hidden="true" />
                <div>
                  <h2 className="text-xl sm:text-2xl font-bold">WORKER DHUNDEIN</h2>
                  <p className="text-base text-white/70">Find Workers</p>
                </div>
              </div>
              <div className="space-y-3">
                <label htmlFor="hero-hire-type" className="sr-only">Job Type / नौकरी का प्रकार</label>
                <select
                  id="hero-hire-type"
                  value={hireJobType}
                  onChange={(e) => setHireJobType(e.target.value)}
                  className="w-full px-4 py-3 rounded-lg bg-white/10 border border-white/20 text-white focus:outline-none focus:ring-2 focus:ring-white/40 text-base"
                >
                  <option value="" className="text-gray-900">Job Type / नौकरी का प्रकार</option>
                  {JOB_CATEGORIES.map((cat) => (
                    <option key={cat.value} value={cat.value} className="text-gray-900">{cat.label} / {cat.labelHi}</option>
                  ))}
                </select>
                <label htmlFor="hero-hire-city" className="sr-only">Workers' city / वर्कर का शहर</label>
                <CityAutocomplete
                  id="hero-hire-city"
                  value={hireCity}
                  onChange={setHireCity}
                  placeholder="City / शहर"
                  className="!bg-white/10 !border-white/20 !text-white !placeholder-white/50"
                />
                <button
                  onClick={() => navigate('/auth/phone?redirect=/employer/browse-workers')}
                  className="w-full bg-white text-blue-700 px-6 py-3 rounded-lg font-bold text-lg hover:bg-gray-100 transition-colors min-h-[48px] flex items-center justify-center gap-2"
                >
                  Search Workers / वर्कर ढूंढें
                  <ArrowRight className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          {/* Job types pill — liquid glass */}
          <div className="text-center">
            <div className="liquid-glass border border-white/20 px-5 sm:px-6 py-3 sm:py-4 rounded-xl inline-block">
              <p className="text-xl sm:text-2xl md:text-3xl font-medium">
                डिलीवरी · ड्राइवर · मैकेनिक · हेल्पर · सेल्स
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
