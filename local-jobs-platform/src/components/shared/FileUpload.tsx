import React, { useCallback, useId, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { Upload, X, FileText, Image as ImageIcon, Loader2, CheckCircle } from 'lucide-react';
import { cn } from '../../shared/lib/cn';
import { useI18n } from '../../shared/lib/i18n';

interface FileUploadProps {
  label?: string;
  accept?: string;
  maxSize?: number; // in bytes
  onFileSelect: (file: File) => void;
  onFileRemove?: () => void;
  error?: string;
  helperText?: string;
  uploadedUrl?: string;
  loading?: boolean;
}

export const FileUpload: React.FC<FileUploadProps> = ({
  label,
  accept = 'image/*,.pdf',
  maxSize = 2 * 1024 * 1024,
  onFileSelect,
  onFileRemove,
  error,
  helperText,
  uploadedUrl,
  loading = false,
}) => {
  const { t } = useI18n();
  const labelId = useId();
  const [preview, setPreview] = useState<string | null>(uploadedUrl || null);
  const [fileName, setFileName] = useState<string>('');
  const sizeMb = (maxSize / (1024 * 1024)).toFixed(0);
  const kinds = accept.includes('image') ? (accept.includes('.pdf') ? 'mediaUpload.imagesOrPdf' : 'mediaUpload.images') : 'mediaUpload.pdf';

  const onDrop = useCallback(
    (acceptedFiles: File[]) => {
      const file = acceptedFiles[0];
      if (!file) return;
      onFileSelect(file);
      setFileName(file.name);
      if (file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onloadend = () => setPreview(reader.result as string);
        reader.readAsDataURL(file);
      } else {
        setPreview(null);
      }
    },
    [onFileSelect]
  );

  const { getRootProps, getInputProps, isDragActive, fileRejections } = useDropzone({
    onDrop,
    accept: accept.split(',').reduce((acc, curr) => ({ ...acc, [curr.trim()]: [] }), {}),
    maxSize,
    multiple: false,
    disabled: loading,
  });

  const handleRemove = () => {
    setPreview(null);
    setFileName('');
    onFileRemove?.();
  };

  const rejection = fileRejections[0]?.errors[0]?.code;

  return (
    <div className="w-full">
      {label && (
        <p id={labelId} className="mb-2 text-base font-semibold text-gray-800">
          {label}
        </p>
      )}

      {/* The drop zone is the control: it opens the picker on tap, Enter or Space through the input's
          ref. The input sits beside it, not inside: a focusable element inside role=button is
          invalid (axe nested-interactive), and it stays out of the accessibility tree. */}
      <input {...getInputProps({ 'aria-hidden': true })} />
      {!preview && !fileName ? (
        <div
          {...getRootProps({ 'aria-labelledby': label ? labelId : undefined, role: 'button' })}
          className={cn(
            'cursor-pointer rounded-lg border-2 border-dashed p-8 text-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500',
            isDragActive ? 'border-primary-500 bg-primary-50' : 'border-gray-300 hover:border-primary-400',
            error && 'border-red-500',
            loading && 'cursor-wait'
          )}
        >
          {loading ? (
            <Loader2 className="mx-auto mb-4 h-12 w-12 animate-spin text-primary-600" aria-hidden="true" />
          ) : (
            <Upload className="mx-auto mb-4 h-12 w-12 text-gray-500" aria-hidden="true" />
          )}
          <p className="mb-1 text-base font-medium text-gray-800">{isDragActive ? t('mediaUpload.dropHere') : t('mediaUpload.tapToUpload')}</p>
          <p className="text-base text-gray-600">
            {t(kinds)} · {t('mediaUpload.maxSize', { size: sizeMb })}
          </p>
        </div>
      ) : (
        <div className="rounded-lg border-2 border-gray-300 p-4">
          <div className="flex items-start gap-4">
            <div className="shrink-0">
              {preview ? (
                <img src={preview} alt="" className="h-20 w-20 rounded object-cover" />
              ) : fileName.endsWith('.pdf') ? (
                <FileText className="h-12 w-12 text-red-600" aria-hidden="true" />
              ) : (
                <ImageIcon className="h-12 w-12 text-primary-600" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-medium text-gray-900">{fileName}</p>
              <p className="mt-1 text-base text-gray-600" aria-live="polite">
                {uploadedUrl ? (
                  <span className="flex items-center gap-1 text-green-800">
                    <CheckCircle className="h-4 w-4" aria-hidden="true" />
                    {t('mediaUpload.uploaded')}
                  </span>
                ) : loading ? (
                  <span className="flex items-center gap-1">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    {t('mediaUpload.uploading')}
                  </span>
                ) : (
                  t('mediaUpload.ready')
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={handleRemove}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
              disabled={loading}
              aria-label={t('mediaUpload.remove')}
            >
              <X className="h-5 w-5 text-gray-600" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {rejection && (
        <p role="alert" className="mt-2 text-base text-red-700">
          {rejection === 'file-too-large' ? t('mediaUpload.tooLarge', { size: sizeMb }) : t('mediaUpload.wrongType')}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-base text-red-700">
          {error}
        </p>
      )}
      {helperText && !error && <p className="mt-2 text-base text-gray-600">{helperText}</p>}
    </div>
  );
};
