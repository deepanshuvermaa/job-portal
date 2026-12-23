import React, { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Camera, Eye, EyeOff, MessageSquareQuote, Pencil, Plus, Save, Trash2, Upload } from 'lucide-react';
import { Button, Card, EmptyState, ErrorState, Input, SkeletonList, Textarea, useConfirm } from '../../../shared/ui';
import { apiErrorMessage, apiFieldErrors, markErrorTold } from '../../../shared/lib/apiError';
import { useI18n } from '../../../shared/lib/i18n';
import { sizedImageUrl } from '../../../shared/lib/imageUrl';
import { initialsOf } from '../../../shared/lib/initials';
import { AdminPage } from '../components/AdminPage';
import { useAdminTestimonials, useTestimonialActions, type AdminTestimonial, type TestimonialFields } from '../testimonials.api';

interface Form {
  author_name: string;
  author_role: string;
  author_company: string;
  quote: string;
  quote_hindi: string;
  is_active: boolean;
  display_order: string;
  consent: boolean;
}

type Field = keyof Form | 'photo';
type Errors = Partial<Record<Field, string>>;

const EMPTY: Form = { author_name: '', author_role: '', author_company: '', quote: '', quote_hindi: '', is_active: true, display_order: '0', consent: false };
/** Where focus goes first when several fields are wrong: the order they appear in. */
const ORDER: Field[] = ['author_name', 'author_role', 'author_company', 'quote', 'quote_hindi', 'display_order', 'photo', 'consent'];
/** What the server takes (the shared upload limit); the bytes are checked again there. */
const PHOTO_TYPES = ['image/jpeg', 'image/png'];
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

const formOf = (item: AdminTestimonial): Form => ({
  author_name: item.author_name,
  author_role: item.author_role ?? '',
  author_company: item.author_company ?? '',
  quote: item.quote,
  quote_hindi: item.quote_hindi ?? '',
  is_active: item.is_active !== false,
  display_order: String(item.display_order ?? 0),
  consent: true,
});

function validate(form: Form, creating: boolean): Errors {
  const errors: Errors = {};
  if (form.author_name.trim().length < 2) errors.author_name = 'adminTestimonials.errName';
  if (form.quote.trim().length < 10) errors.quote = 'adminTestimonials.errQuote';
  if (!/^\d{1,4}$/.test(form.display_order.trim())) errors.display_order = 'adminTestimonials.errOrder';
  if (creating && !form.consent) errors.consent = 'adminTestimonials.errConsent';
  return errors;
}

/** The server's field problems, marked on the fields with our own words (its text is English-only). */
function serverErrors(error: unknown): Errors {
  const errors: Errors = {};
  for (const { path } of apiFieldErrors(error)) {
    if (path === 'consent') errors.consent = 'adminTestimonials.errConsent';
    else if (ORDER.includes(path as Field)) errors[path as Field] = 'adminTestimonials.errField';
  }
  return errors;
}

const Avatar: React.FC<{ name: string; url: string | null }> = ({ name, url }) =>
  url ? (
    <img src={sizedImageUrl(url, 56)} alt="" width={56} height={56} className="h-14 w-14 flex-none rounded-full object-cover" />
  ) : (
    <span aria-hidden="true" className="flex h-14 w-14 flex-none items-center justify-center rounded-full bg-primary-50 text-lg font-semibold text-primary-800">
      {initialsOf(name) || <Camera className="h-6 w-6" />}
    </span>
  );

/** One testimonial as the home page will show it, with what the owner can do to it. */
const TestimonialCard: React.FC<{ item: AdminTestimonial; onEdit: (item: AdminTestimonial) => void }> = ({ item, onEdit }) => {
  const { t } = useI18n();
  const confirmAction = useConfirm();
  const actions = useTestimonialActions();
  const failed = (e: unknown) => toast.error(apiErrorMessage(e, t));
  const shown = item.is_active !== false;
  const about = [item.author_role, item.author_company].filter(Boolean).join(' · ');

  const toggle = () =>
    actions.edit.mutate({ id: item.id, is_active: !shown }, { onSuccess: () => toast.success(t(shown ? 'adminTestimonials.hidden' : 'adminTestimonials.shown')), onError: failed });
  const remove = async () => {
    const ok = await confirmAction({ title: t('adminTestimonials.deleteTitle'), message: t('adminTestimonials.deleteBody', { name: item.author_name }), confirmLabel: t('adminTestimonials.delete'), tone: 'danger' });
    if (ok) actions.remove.mutate({ id: item.id }, { onSuccess: () => toast.success(t('adminTestimonials.deleted')), onError: failed });
  };

  return (
    <Card>
      <article aria-labelledby={`tm-name-${item.id}`} className="space-y-3">
        <div className="flex flex-wrap items-start gap-3">
          <Avatar name={item.author_name} url={item.photo_url} />
          <div className="min-w-0 flex-1">
            <p id={`tm-name-${item.id}`} className="text-lg font-semibold text-gray-900">{item.author_name}</p>
            {about && <p className="text-base text-gray-600">{about}</p>}
          </div>
          <span className={shown ? 'rounded-full bg-green-50 px-3 py-1 text-base font-medium text-green-800' : 'rounded-full bg-gray-100 px-3 py-1 text-base font-medium text-gray-700'}>
            {t(shown ? 'adminTestimonials.statusShown' : 'adminTestimonials.statusHidden')}
          </span>
        </div>
        <blockquote className="text-base text-gray-800">“{item.quote}”</blockquote>
        {item.quote_hindi && <blockquote lang="hi" className="text-base text-gray-800">“{item.quote_hindi}”</blockquote>}
        <p className="text-base text-gray-600">{t('adminTestimonials.orderLine', { order: item.display_order ?? 0 })}</p>
        <div className="flex flex-wrap gap-2 border-t border-gray-100 pt-3">
          <Button variant="outline" size="sm" onClick={() => onEdit(item)} icon={<Pencil className="h-4 w-4" aria-hidden="true" />}>{t('adminTestimonials.edit')}</Button>
          <Button variant="outline" size="sm" onClick={toggle} loading={actions.edit.isPending} icon={shown ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}>
            {t(shown ? 'adminTestimonials.hide' : 'adminTestimonials.show')}
          </Button>
          <Button variant="outline" size="sm" onClick={remove} loading={actions.remove.isPending} icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}>{t('adminTestimonials.delete')}</Button>
        </div>
      </article>
    </Card>
  );
};

/**
 * Testimonials for the home page (owner only). Only real people's words, entered with their agreement: creating one
 * needs the consent tick, which the server records in the audit log. A photo is uploaded once the row is saved.
 */
export const AdminTestimonialsPage: React.FC = () => {
  const { t } = useI18n();
  const list = useAdminTestimonials();
  const actions = useTestimonialActions();
  const [editing, setEditing] = useState<AdminTestimonial | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [photo, setPhoto] = useState<File | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<unknown>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const preview = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const creating = editing === null;
  const set = <K extends keyof Form>(field: K, value: Form[K]) => setForm((f) => ({ ...f, [field]: value }));
  const error = (field: Field) => {
    const key = errors[field];
    return key ? t(key) : undefined;
  };
  const busy = actions.create.isPending || actions.edit.isPending || actions.photo.isPending;

  const showErrors = (found: Errors) => {
    setErrors(found);
    const first = ORDER.find((field) => found[field]);
    if (first) document.getElementById(`tm-${first}`)?.focus();
    return Boolean(first);
  };

  const reset = () => {
    setEditing(null);
    setForm(EMPTY);
    setPhoto(null);
    setErrors({});
    setFailure(null);
  };

  const startEdit = (item: AdminTestimonial) => {
    reset();
    setEditing(item);
    setForm(formOf(item));
    document.getElementById('tm-author_name')?.focus();
  };

  const pick = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // so the same photo can be picked again
    if (!file) return;
    const ok = PHOTO_TYPES.includes(file.type) && file.size <= MAX_PHOTO_BYTES;
    setErrors((current) => ({ ...current, photo: ok ? undefined : 'adminTestimonials.errPhoto' }));
    if (ok) setPhoto(file);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (showErrors(validate(form, creating))) return;
    setFailure(null);
    const fields: TestimonialFields = {
      author_name: form.author_name.trim(),
      author_role: form.author_role.trim(),
      author_company: form.author_company.trim(),
      quote: form.quote.trim(),
      quote_hindi: form.quote_hindi.trim(),
      is_active: form.is_active,
      display_order: Number(form.display_order),
    };
    let saved: AdminTestimonial;
    try {
      saved = creating ? await actions.create.mutateAsync(fields) : await actions.edit.mutateAsync({ id: editing.id, ...fields });
    } catch (e) {
      markErrorTold(e);
      if (!showErrors(serverErrors(e))) setFailure(e);
      return;
    }
    if (photo) {
      try {
        await actions.photo.mutateAsync({ id: saved.id, file: photo });
      } catch (e) {
        markErrorTold(e);
        // The row exists now: stay on it, so trying the photo again does not add a second testimonial.
        setEditing(saved);
        setForm(formOf(saved));
        showErrors({ photo: 'adminTestimonials.photoFailed' });
        return;
      }
    }
    toast.success(t(creating ? 'adminTestimonials.added' : 'adminTestimonials.saved'));
    reset();
  };

  const currentPhoto = preview ?? editing?.photo_url ?? null;

  return (
    <AdminPage title={t('adminTestimonials.title')} subtitle={t('adminTestimonials.subtitle')}>
      <Card>
        <form onSubmit={submit} noValidate className="space-y-4" aria-labelledby="tm-form-title">
          <h2 id="tm-form-title" className="text-lg font-semibold text-gray-900">{t(creating ? 'adminTestimonials.addTitle' : 'adminTestimonials.editTitle')}</h2>
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-base text-gray-900">{t('adminTestimonials.rule')}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input id="tm-author_name" label={t('adminTestimonials.name')} required maxLength={80} autoComplete="off" value={form.author_name} onChange={(e) => set('author_name', e.target.value)} error={error('author_name')} />
            <Input id="tm-author_role" label={t('adminTestimonials.role')} maxLength={80} autoComplete="off" value={form.author_role} onChange={(e) => set('author_role', e.target.value)} error={error('author_role')} helperText={t('adminTestimonials.roleHint')} />
            <Input id="tm-author_company" label={t('adminTestimonials.company')} maxLength={120} autoComplete="off" value={form.author_company} onChange={(e) => set('author_company', e.target.value)} error={error('author_company')} helperText={t('adminTestimonials.companyHint')} />
            <Input id="tm-display_order" label={t('adminTestimonials.order')} type="number" inputMode="numeric" min={0} max={9999} step={1} value={form.display_order} onChange={(e) => set('display_order', e.target.value)} error={error('display_order')} helperText={t('adminTestimonials.orderHint')} />
          </div>
          <Textarea id="tm-quote" label={t('adminTestimonials.quote')} required maxLength={400} rows={3} value={form.quote} onChange={(e) => set('quote', e.target.value)} error={error('quote')} helperText={t('adminTestimonials.quoteHint')} />
          <Textarea id="tm-quote_hindi" lang="hi" label={t('adminTestimonials.quoteHindi')} maxLength={400} rows={3} value={form.quote_hindi} onChange={(e) => set('quote_hindi', e.target.value)} error={error('quote_hindi')} helperText={t('adminTestimonials.quoteHindiHint')} />

          <div className="space-y-2">
            <p className="text-base font-semibold text-gray-800">{t('adminTestimonials.photo')}</p>
            <div className="flex flex-wrap items-center gap-3">
              <Avatar name={form.author_name} url={currentPhoto} />
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button type="button" variant="outline" onClick={() => cameraRef.current?.click()} icon={<Camera className="h-5 w-5" aria-hidden="true" />}>{t('adminTestimonials.takePhoto')}</Button>
                <Button
                  id="tm-photo"
                  type="button"
                  variant="outline"
                  onClick={() => galleryRef.current?.click()}
                  aria-describedby={errors.photo ? 'tm-photo-error' : 'tm-photo-hint'}
                  icon={<Upload className="h-5 w-5" aria-hidden="true" />}
                >
                  {t('adminTestimonials.choosePhoto')}
                </Button>
              </div>
            </div>
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" onChange={pick} className="hidden" aria-label={t('adminTestimonials.takePhoto')} />
            <input ref={galleryRef} type="file" accept={PHOTO_TYPES.join(',')} onChange={pick} className="hidden" aria-label={t('adminTestimonials.choosePhoto')} />
            {errors.photo ? (
              <p id="tm-photo-error" role="alert" className="text-base font-medium text-red-700">{t(errors.photo)}</p>
            ) : (
              <p id="tm-photo-hint" className="text-base text-gray-600">{photo ? photo.name : t('adminTestimonials.photoHint')}</p>
            )}
          </div>

          <label className="flex min-h-[48px] items-center gap-3 text-base text-gray-800">
            <input id="tm-is_active" type="checkbox" className="h-6 w-6 flex-none rounded border-gray-400 accent-primary-600" checked={form.is_active} onChange={(e) => set('is_active', e.target.checked)} />
            <span>{t('adminTestimonials.active')}</span>
          </label>
          {creating && (
            <div>
              <label className="flex min-h-[48px] items-start gap-3 text-base text-gray-800">
                <input
                  id="tm-consent"
                  type="checkbox"
                  className="mt-1 h-6 w-6 flex-none rounded border-gray-400 accent-primary-600"
                  checked={form.consent}
                  onChange={(e) => set('consent', e.target.checked)}
                  aria-invalid={errors.consent ? true : undefined}
                  aria-describedby={errors.consent ? 'tm-consent-error' : undefined}
                />
                <span>{t('adminTestimonials.consent')}</span>
              </label>
              {errors.consent && <p id="tm-consent-error" role="alert" className="text-base font-medium text-red-700">{t(errors.consent)}</p>}
            </div>
          )}

          {failure !== null && <ErrorState compact error={failure} />}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="submit" loading={busy} icon={creating ? <Plus className="h-5 w-5" aria-hidden="true" /> : <Save className="h-5 w-5" aria-hidden="true" />}>
              {t(creating ? 'adminTestimonials.add' : 'adminTestimonials.save')}
            </Button>
            {!creating && <Button type="button" variant="outline" onClick={reset}>{t('adminTestimonials.cancel')}</Button>}
          </div>
        </form>
      </Card>

      <section aria-labelledby="tm-list" className="mt-6 space-y-3">
        <h2 id="tm-list" className="text-lg font-semibold text-gray-900">{t('adminTestimonials.listTitle')}</h2>
        {list.isPending && <SkeletonList count={2} />}
        {list.isError && <ErrorState error={list.error} onRetry={() => list.refetch()} />}
        {list.data?.length === 0 && <EmptyState icon={MessageSquareQuote} title={t('adminTestimonials.empty')} description={t('adminTestimonials.emptyHint')} />}
        {list.data?.map((item) => <TestimonialCard key={item.id} item={item} onEdit={startEdit} />)}
      </section>
    </AdminPage>
  );
};
