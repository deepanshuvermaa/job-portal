const CLOUDINARY_UPLOAD = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/;

/**
 * A photo or logo URL sized for how big it is shown. Cloudinary serves the original upload (often a
 * multi-megabyte phone photo) unless asked otherwise, so for Cloudinary image URLs this inserts a delivery
 * transformation: twice the display size for sharp screens, the best format the browser takes (WebP/AVIF),
 * automatic quality, and never upscaled. Any other URL (a local preview, another host) comes back unchanged,
 * and so does a signed Cloudinary URL, whose signature would break if its path changed.
 */
export function sizedImageUrl(url: string, displayPx: number): string;
export function sizedImageUrl(url: string | null | undefined, displayPx: number): string | undefined;
export function sizedImageUrl(url: string | null | undefined, displayPx: number): string | undefined {
  if (!url) return undefined;
  const match = CLOUDINARY_UPLOAD.exec(url);
  if (!match || /(^|\/)s--[^/]+--\//.test(match[2])) return url;
  return `${match[1]}f_auto,q_auto,c_limit,w_${Math.round(displayPx * 2)}/${match[2]}`;
}
