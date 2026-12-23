import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { CheckCircle, Copy, Eye, EyeOff, KeyRound, Send } from 'lucide-react';
import { Button, ButtonLink, Card, ErrorState, Input } from '../../../shared/ui';
import { apiFieldErrors, getApiErrorCode, markErrorTold } from '../../../shared/lib/apiError';
import { useI18n } from '../../../shared/lib/i18n';
import {
  EMPTY_POST_JOB,
  POST_JOB_ERROR_ORDER,
  serverPostJobErrors,
  toJobPayload,
  validatePostJob,
  type PostJobErrors,
  type PostJobForm,
} from '../../employer/postJobForm';
import { BasicsSection, ContactSection, LocationSection, PaySection, RequirementsSection, ScheduleSection, SkillsPerksSection, Section } from '../../employer/components/PostJobSections';
import { AdminPage } from '../components/AdminPage';
import { passwordProblem } from '../../../shared/lib/password';
import { readablePassword } from '../password';
import { usePostJobForEmployer, type AssistedJobResult } from '../team.api';

interface EmployerForm {
  phone: string;
  contact_person: string;
  business_name: string;
  email: string;
  city: string;
  locality: string;
  password: string;
  consent: boolean;
}

type EmployerErrors = Partial<Record<keyof EmployerForm, string>>;
const EMPLOYER_ORDER: (keyof EmployerForm)[] = ['phone', 'contact_person', 'business_name', 'email', 'city', 'password', 'consent'];
const EMPTY_EMPLOYER: EmployerForm = { phone: '', contact_person: '', business_name: '', email: '', city: '', locality: '', password: '', consent: false };

function validateEmployer(form: EmployerForm): EmployerErrors {
  const errors: EmployerErrors = {};
  if (!/^[6-9]\d{9}$/.test(form.phone)) errors.phone = 'adminPostJob.errPhone';
  if (!form.contact_person.trim()) errors.contact_person = 'adminPostJob.errName';
  if (!form.business_name.trim()) errors.business_name = 'adminPostJob.errBusiness';
  if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) errors.email = 'adminPostJob.errEmail';
  if (!form.city.trim()) errors.city = 'adminPostJob.errCity';
  const problem = form.password ? passwordProblem(form.password, form.phone) : null;
  if (problem) errors.password = problem === 'short' ? 'adminPostJob.errPasswordShort' : 'adminPostJob.errPasswordPhone';
  if (!form.consent) errors.consent = 'adminPostJob.errConsent';
  return errors;
}

/** Server field errors under `employer.` (and the consent tick), for the fields this form shows. */
function serverEmployerErrors(error: unknown): EmployerErrors {
  const errors: EmployerErrors = {};
  for (const { path } of apiFieldErrors(error)) {
    const field = (path === 'consent' ? 'consent' : path.replace(/^employer\./, '')) as keyof EmployerForm;
    if (EMPLOYER_ORDER.includes(field)) errors[field] = field === 'consent' ? 'adminPostJob.errConsent' : 'adminPostJob.errField';
  }
  return errors;
}

const Done: React.FC<{ result: AssistedJobResult; employer: EmployerForm; onAgain: (sameEmployer: boolean) => void }> = ({ result, employer, onAgain }) => {
  const { t } = useI18n();
  const signIn = `${window.location.origin}/auth/phone`;
  const message = t('adminPostJob.shareText', { business: employer.business_name, title: result.job.title, link: signIn, phone: employer.phone, password: employer.password });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      toast.success(t('adminPostJob.copied'));
    } catch {
      toast.error(t('adminPostJob.copyFailed'));
    }
  };
  return (
    <Card>
      <div role="status" className="space-y-4">
        <p className="flex items-center gap-2 text-xl font-semibold text-gray-900">
          <CheckCircle className="h-6 w-6 text-green-700" aria-hidden="true" />
          {t('adminPostJob.doneTitle', { business: employer.business_name })}
        </p>
        <p className="text-base text-gray-700">{t(result.employer.created ? 'adminPostJob.doneCreated' : 'adminPostJob.doneExisting')}</p>
        {result.employer.password_set && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
            <p className="text-base font-semibold text-gray-900">{t('adminPostJob.shareTitle')}</p>
            <dl className="mt-2 grid gap-1 text-base text-gray-800 sm:grid-cols-2">
              <div><dt className="inline text-gray-600">{t('adminPostJob.phone')}: </dt><dd className="inline font-mono font-semibold">{employer.phone}</dd></div>
              <div><dt className="inline text-gray-600">{t('adminPostJob.password')}: </dt><dd className="inline font-mono font-semibold">{employer.password}</dd></div>
            </dl>
            <p className="mt-2 text-base text-gray-700">{t('adminPostJob.shareHint')}</p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <Button variant="outline" onClick={copy} icon={<Copy className="h-4 w-4" aria-hidden="true" />}>{t('adminPostJob.copy')}</Button>
              <a
                href={`https://wa.me/91${employer.phone}?text=${encodeURIComponent(message)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-green-700 px-4 font-semibold text-white"
              >
                {t('adminPostJob.whatsapp')}
              </a>
            </div>
          </div>
        )}
        <div className="flex flex-col gap-2 border-t border-gray-100 pt-4 sm:flex-row">
          <ButtonLink to={`/admin/jobs/${result.job.id}`}>{t('adminPostJob.viewJob')}</ButtonLink>
          <Button variant="outline" onClick={() => onAgain(true)}>{t('adminPostJob.againSame')}</Button>
          <Button variant="outline" onClick={() => onAgain(false)}>{t('adminPostJob.againNew')}</Button>
        </div>
      </div>
    </Card>
  );
};

/**
 * Assisted posting: the admin fills in the employer's basics and the job on their behalf, for an employer who will not
 * fill the form. A new number gets an account (with an optional temporary password); a known employer's account is
 * used as it is.
 */
export const AdminPostJobPage: React.FC = () => {
  const { t } = useI18n();
  const post = usePostJobForEmployer();
  const [employer, setEmployer] = useState<EmployerForm>(EMPTY_EMPLOYER);
  const [form, setForm] = useState<PostJobForm>(EMPTY_POST_JOB);
  const [employerErrors, setEmployerErrors] = useState<EmployerErrors>({});
  const [errors, setErrors] = useState<PostJobErrors>({});
  const [showPassword, setShowPassword] = useState(false);
  const [result, setResult] = useState<AssistedJobResult | null>(null);
  const set = <K extends keyof PostJobForm>(field: K, value: PostJobForm[K]) => setForm((f) => ({ ...f, [field]: value }));
  const setE = <K extends keyof EmployerForm>(field: K, value: EmployerForm[K]) => setEmployer((e) => ({ ...e, [field]: value }));

  const showErrors = (foundEmployer: EmployerErrors, foundJob: PostJobErrors) => {
    setEmployerErrors(foundEmployer);
    setErrors(foundJob);
    const employerField = EMPLOYER_ORDER.find((field) => foundEmployer[field]);
    const jobField = POST_JOB_ERROR_ORDER.find((field) => foundJob[field]);
    document.getElementById(employerField ? `emp-${employerField}` : `post-${jobField}`)?.focus();
    return Boolean(employerField || jobField);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (showErrors(validateEmployer(employer), validatePostJob(form))) return;
    const body = {
      employer: {
        phone: employer.phone,
        contact_person: employer.contact_person.trim(),
        business_name: employer.business_name.trim(),
        city: employer.city.trim(),
        ...(employer.email.trim() ? { email: employer.email.trim() } : {}),
        ...(employer.locality.trim() ? { locality: employer.locality.trim() } : {}),
        ...(employer.password ? { password: employer.password } : {}),
      },
      job: toJobPayload(form),
      consent: true as const,
    };
    post.mutate(body, {
      onSuccess: (data) => {
        setResult(data);
        window.scrollTo({ top: 0 });
      },
      onError: (error) => {
        markErrorTold(error);
        showErrors(serverEmployerErrors(error), serverPostJobErrors(error, 'job.'));
      },
    });
  };

  const again = (sameEmployer: boolean) => {
    setResult(null);
    setForm(EMPTY_POST_JOB);
    setEmployer(sameEmployer ? { ...employer, password: '', consent: false } : EMPTY_EMPLOYER);
    post.reset();
  };

  const code = post.isError ? getApiErrorCode(post.error) : null;
  const fieldless = post.isError && Object.keys({ ...serverEmployerErrors(post.error), ...serverPostJobErrors(post.error, 'job.') }).length === 0;
  const sectionProps = { form, errors, set };

  return (
    <AdminPage title={t('adminPostJob.title')} subtitle={t('adminPostJob.subtitle')}>
      {result ? (
        <Done result={result} employer={employer} onAgain={again} />
      ) : (
        <form onSubmit={submit} noValidate className="space-y-4">
          <Card>
            <Section title={t('adminPostJob.employerTitle')}>
              <p className="text-base text-gray-700">{t('adminPostJob.employerHint')}</p>
              <Input
                id="emp-phone"
                label={t('adminPostJob.phone')}
                inputMode="numeric"
                autoComplete="off"
                maxLength={10}
                required
                value={employer.phone}
                onChange={(e) => setE('phone', e.target.value.replace(/\D/g, '').slice(0, 10))}
                error={employerErrors.phone && t(employerErrors.phone)}
                helperText={t('adminPostJob.phoneHint')}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <Input id="emp-contact_person" label={t('adminPostJob.name')} required value={employer.contact_person} onChange={(e) => setE('contact_person', e.target.value)} error={employerErrors.contact_person && t(employerErrors.contact_person)} />
                <Input id="emp-business_name" label={t('adminPostJob.business')} required value={employer.business_name} onChange={(e) => setE('business_name', e.target.value)} error={employerErrors.business_name && t(employerErrors.business_name)} helperText={t('adminPostJob.businessHint')} />
                <Input
                  id="emp-city"
                  label={t('adminPostJob.city')}
                  required
                  value={employer.city}
                  onChange={(e) => setE('city', e.target.value)}
                  // The job is usually in the employer's city: fill it in once, the admin can still change it.
                  onBlur={() => !form.city.trim() && employer.city.trim() && set('city', employer.city.trim())}
                  error={employerErrors.city && t(employerErrors.city)}
                />
                <Input id="emp-locality" label={t('adminPostJob.locality')} value={employer.locality} onChange={(e) => setE('locality', e.target.value)} />
                <Input id="emp-email" type="email" label={t('adminPostJob.email')} autoComplete="off" value={employer.email} onChange={(e) => setE('email', e.target.value)} error={employerErrors.email && t(employerErrors.email)} helperText={t('adminPostJob.optional')} />
              </div>
              <div className="space-y-2">
                <Input
                  id="emp-password"
                  type={showPassword ? 'text' : 'password'}
                  label={t('adminPostJob.password')}
                  autoComplete="new-password"
                  value={employer.password}
                  onChange={(e) => setE('password', e.target.value)}
                  error={employerErrors.password && t(employerErrors.password)}
                  helperText={t('adminPostJob.passwordHint')}
                />
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => { setE('password', readablePassword()); setShowPassword(true); }} icon={<KeyRound className="h-4 w-4" aria-hidden="true" />}>
                    {t('adminPostJob.generate')}
                  </Button>
                  <Button type="button" variant="ghost" size="sm" aria-pressed={showPassword} onClick={() => setShowPassword((v) => !v)} icon={showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}>
                    {t(showPassword ? 'adminPostJob.hide' : 'adminPostJob.show')}
                  </Button>
                </div>
              </div>
              <label className="flex min-h-[48px] items-start gap-3 text-base text-gray-800">
                <input
                  id="emp-consent"
                  type="checkbox"
                  className="mt-1 h-6 w-6 flex-none rounded border-gray-400 accent-primary-600"
                  checked={employer.consent}
                  onChange={(e) => setE('consent', e.target.checked)}
                  aria-invalid={employerErrors.consent ? true : undefined}
                  aria-describedby={employerErrors.consent ? 'emp-consent-error' : undefined}
                />
                <span>{t('adminPostJob.consent')}</span>
              </label>
              {employerErrors.consent && <p id="emp-consent-error" className="text-base font-medium text-red-700">{t(employerErrors.consent)}</p>}
            </Section>
          </Card>
          <Card>
            <div className="space-y-5">
              <BasicsSection {...sectionProps} />
              <LocationSection {...sectionProps} />
              <PaySection {...sectionProps} />
              <ScheduleSection {...sectionProps} />
              <SkillsPerksSection {...sectionProps} />
              <RequirementsSection {...sectionProps} />
              <ContactSection {...sectionProps} />
            </div>
          </Card>
          {code === 'CONFLICT' && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-base text-red-800">{t('adminPostJob.conflict')}</p>}
          {fieldless && code !== 'CONFLICT' && <ErrorState compact error={post.error} />}
          <Button type="submit" size="xl" fullWidth loading={post.isPending} icon={<Send className="h-5 w-5" aria-hidden="true" />}>
            {t('adminPostJob.submit')}
          </Button>
          <p className="text-center text-base">
            <Link to="/admin/jobs" className="font-medium text-primary-700 underline">{t('adminPostJob.cancel')}</Link>
          </p>
        </form>
      )}
    </AdminPage>
  );
};
