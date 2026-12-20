import { RotateCw, WifiOff, TriangleAlert } from 'lucide-react';
import { cn } from '../shared/lib/cn';
import { buttonClasses } from '../shared/ui/buttonStyles';

/*
 * This copy deliberately lives outside the i18n registry. The crash screen must render even when
 * the registry, the store or the router is what failed, so it shows Hindi first with English below.
 */
const COPY = {
  hi: {
    title: 'कुछ गड़बड़ हो गई',
    body: 'ऐप फिर से खोलें। आपकी जानकारी सुरक्षित है।',
    offline: 'इंटरनेट बंद लग रहा है। कनेक्शन जाँचें, फिर ऐप दोबारा खोलें।',
    reload: 'फिर से खोलें',
    home: 'होम पर जाएँ',
  },
  en: {
    title: 'Something went wrong',
    body: 'Reload the app. Your information is safe.',
    offline: 'You seem to be offline. Check your connection, then reload.',
    reload: 'Reload',
    home: 'Go to home',
  },
} as const;

export function CrashScreen({ offline }: { offline: boolean }) {
  const Icon = offline ? WifiOff : TriangleAlert;
  return (
    <main className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
      <div role="alert" className="w-full max-w-sm text-center">
        <Icon className="mx-auto h-12 w-12 text-amber-600" aria-hidden="true" />
        <h1 lang="hi" className="mt-4 text-2xl font-bold text-gray-900">
          {COPY.hi.title}
        </h1>
        <p lang="hi" className="mt-2 text-base text-gray-700">
          {offline ? COPY.hi.offline : COPY.hi.body}
        </p>
        <p lang="en" className="mt-3 text-base text-gray-600">
          {COPY.en.title}. {offline ? COPY.en.offline : COPY.en.body}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className={cn(buttonClasses({ variant: 'primary', size: 'xl', fullWidth: true }), 'mt-8')}
        >
          <RotateCw className="h-5 w-5" aria-hidden="true" />
          <span lang="hi">{COPY.hi.reload}</span>
          <span aria-hidden="true">·</span>
          <span lang="en">{COPY.en.reload}</span>
        </button>
        <a
          href={import.meta.env.BASE_URL}
          className={cn(buttonClasses({ variant: 'ghost', size: 'md', fullWidth: true }), 'mt-3')}
        >
          <span lang="hi">{COPY.hi.home}</span>
          <span aria-hidden="true">·</span>
          <span lang="en">{COPY.en.home}</span>
        </a>
      </div>
    </main>
  );
}
