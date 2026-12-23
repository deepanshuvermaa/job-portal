import React from 'react';
import { MessageCircle } from 'lucide-react';
import { useI18n } from '../../../shared/lib/i18n';
import { cn } from '../../../shared/lib/cn';
import { buttonClasses } from '../../../shared/ui';

/** "Send to a friend": opens WhatsApp with the message ready to pick a contact; nothing is sent by us. */
export const WhatsAppShare: React.FC<{ text: string; className?: string }> = ({ text, className }) => {
  const { t } = useI18n();
  return (
    <a
      href={`https://wa.me/?text=${encodeURIComponent(text)}`}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(buttonClasses({ variant: 'outline', size: 'lg' }), 'no-underline', className)}
    >
      <MessageCircle className="h-5 w-5 text-green-600" aria-hidden="true" />
      {t('seoPages.shareWhatsApp')}
    </a>
  );
};
