import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { FileText, Loader2 } from 'lucide-react';
import { useI18n } from '../../../shared/lib/i18n';
import { apiErrorMessage } from '../../../shared/lib/apiError';
import { getDocumentSignedUrl, isPrivateRef, type DocumentKind } from '../api';

const LINK_CLASS =
  'inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 text-base font-medium text-gray-800 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500';

/**
 * Opens a stored document. Private `cld:` refs need a 5-minute signed URL first; the tab is
 * opened during the click so popup blockers allow it, then pointed at the URL once it arrives.
 */
export const DocumentLink: React.FC<{ userId: string; kind: DocumentKind; stored: string; label: string }> = ({
  userId,
  kind,
  stored,
  label,
}) => {
  const { t } = useI18n();
  const [opening, setOpening] = useState(false);

  if (!isPrivateRef(stored)) {
    return (
      <a href={stored} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
        <FileText className="h-4 w-4" aria-hidden="true" />
        {label}
      </a>
    );
  }

  const open = async () => {
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    setOpening(true);
    try {
      const url = await getDocumentSignedUrl(userId, kind);
      if (tab) tab.location.href = url;
      else window.location.assign(url);
    } catch (error) {
      tab?.close();
      toast.error(`${t('adminDocs.openError')} ${apiErrorMessage(error, t)}`);
    } finally {
      setOpening(false);
    }
  };

  return (
    <button type="button" onClick={open} disabled={opening} className={LINK_CLASS} aria-busy={opening || undefined}>
      {opening ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <FileText className="h-4 w-4" aria-hidden="true" />}
      {label}
    </button>
  );
};
