import React, { useRef, useState } from 'react';
import { Camera, Upload, X } from 'lucide-react';
import { Button } from '../../shared/ui';
import { useI18n } from '../../shared/lib/i18n';
import { sizedImageUrl } from '../../shared/lib/imageUrl';

interface ProfilePhotoUploadProps {
  currentPhotoUrl?: string;
  /** Rejecting shows an inline "upload failed" message and restores the previous photo. */
  onUpload: (file: File) => Promise<void>;
  label?: string;
}

export const ProfilePhotoUpload: React.FC<ProfilePhotoUploadProps> = ({ currentPhotoUrl, onUpload, label }) => {
  const { t } = useI18n();
  const [preview, setPreview] = useState<string | null>(currentPhotoUrl || null);
  const [uploading, setUploading] = useState(false);
  const [failed, setFailed] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const previous = preview;
    const reader = new FileReader();
    reader.onloadend = () => setPreview(reader.result as string);
    reader.readAsDataURL(file);

    setFailed(false);
    setUploading(true);
    try {
      await onUpload(file);
    } catch {
      setFailed(true);
      setPreview(previous);
    } finally {
      setUploading(false);
    }
  };

  const handleRemove = () => {
    setPreview(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (cameraInputRef.current) cameraInputRef.current.value = '';
  };

  return (
    <div className="space-y-3">
      <p className="text-base font-semibold text-gray-800">{label ?? t('mediaUpload.photoLabel')}</p>

      <div className="flex items-center gap-4">
        {preview ? (
          <div className="relative">
            <img src={sizedImageUrl(preview, 96)} alt="" width={96} height={96} className="h-24 w-24 rounded-full border-2 border-gray-300 object-cover" />
            <button
              type="button"
              onClick={handleRemove}
              className="absolute -right-2 -top-2 inline-flex h-11 w-11 items-center justify-center rounded-full bg-white text-gray-700 shadow ring-1 ring-gray-200 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
              aria-label={t('mediaUpload.removePhoto')}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className="flex h-24 w-24 items-center justify-center rounded-full bg-gray-100 text-gray-500" aria-hidden="true">
            <Camera size={32} />
          </div>
        )}

        <div className="flex flex-col gap-2">
          <Button type="button" variant="outline" size="md" onClick={() => fileInputRef.current?.click()} loading={uploading} icon={<Upload size={16} aria-hidden="true" />}>
            {t('mediaUpload.choosePhoto')}
          </Button>
          <Button type="button" variant="outline" size="md" onClick={() => cameraInputRef.current?.click()} disabled={uploading} icon={<Camera size={16} aria-hidden="true" />}>
            {t('mediaUpload.takePhoto')}
          </Button>
          <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileSelect} className="hidden" aria-label={t('mediaUpload.choosePhoto')} />
          <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" onChange={handleFileSelect} className="hidden" aria-label={t('mediaUpload.takePhoto')} />
        </div>
      </div>

      {failed ? (
        <p role="alert" className="text-base text-red-700">
          {t('mediaUpload.uploadFailed')}
        </p>
      ) : (
        <p className="text-base text-gray-600">{t('mediaUpload.photoHint')}</p>
      )}
    </div>
  );
};
