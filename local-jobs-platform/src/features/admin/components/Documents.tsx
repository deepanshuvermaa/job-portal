import React from 'react';
import { Image } from 'lucide-react';
import { useI18n } from '../../../shared/lib/i18n';
import type { DocumentKind } from '../api';
import { DocumentLink } from './DocumentLink';

type DocEntry = [kind: DocumentKind, stored: string | null | undefined, labelKey: string];

const DocumentList: React.FC<{ userId: string; docs: DocEntry[]; photoUrl?: string | null }> = ({ userId, docs, photoUrl }) => {
  const { t } = useI18n();
  const present = docs.filter((d): d is [DocumentKind, string, string] => Boolean(d[1]));
  return (
    <div className="mt-3 border-t pt-3">
      <p className="mb-2 text-base font-semibold text-gray-800">{t('adminDocs.title')}</p>
      <div className="flex flex-wrap gap-2">
        {present.map(([kind, stored, labelKey]) => (
          <DocumentLink key={kind} userId={userId} kind={kind} stored={stored} label={t(labelKey)} />
        ))}
        {photoUrl && (
          <a
            href={photoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 text-base font-medium text-gray-800 hover:bg-gray-50"
          >
            <Image className="h-4 w-4" aria-hidden="true" />
            {t('adminDocs.photo')}
          </a>
        )}
        {present.length === 0 && !photoUrl && <span className="text-base text-gray-600">{t('adminDocs.none')}</span>}
      </div>
    </div>
  );
};

interface WorkerDocs {
  user_id: string;
  aadhaar_front_url?: string | null;
  aadhaar_back_url?: string | null;
  resume_url?: string | null;
  photo_url?: string | null;
}

export const WorkerDocuments: React.FC<{ worker: WorkerDocs }> = ({ worker }) => (
  <DocumentList
    userId={worker.user_id}
    photoUrl={worker.photo_url}
    docs={[
      ['aadhaar_front', worker.aadhaar_front_url, 'adminDocs.aadhaarFront'],
      ['aadhaar_back', worker.aadhaar_back_url, 'adminDocs.aadhaarBack'],
      ['resume', worker.resume_url, 'adminDocs.resume'],
    ]}
  />
);

interface EmployerDocs {
  user_id: string;
  gst_certificate_url?: string | null;
  business_license_url?: string | null;
  pan_card_url?: string | null;
}

export const EmployerDocuments: React.FC<{ employer: EmployerDocs }> = ({ employer }) => (
  <DocumentList
    userId={employer.user_id}
    docs={[
      ['gst_certificate', employer.gst_certificate_url, 'adminDocs.gst'],
      ['business_license', employer.business_license_url, 'adminDocs.license'],
      ['pan_card', employer.pan_card_url, 'adminDocs.pan'],
    ]}
  />
);
