'use client';

import { type ReactNode, useEffect, useState } from 'react';

/** Browsers block top-level data: navigation. Raster uploads use a typed Blob
 * so the browser can open the original image in its native full-photo viewer. */
export function FullPhotoLink({ source, label, className, children }: { source: string; label: string; className?: string; children: ReactNode }) {
  const [href, setHref] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let objectUrl = '';
    setHref(''); setError('');
    try {
      if (source.startsWith('data:')) {
        const match = /^data:(image\/(?:jpeg|png|webp|gif|avif));base64,([A-Za-z0-9+/=\s]+)$/i.exec(source);
        if (!match) throw new Error('Unsupported image');
        const decoded = atob(match[2].replace(/\s/g, ''));
        const bytes = new Uint8Array(decoded.length);
        for (let index = 0; index < decoded.length; index++) bytes[index] = decoded.charCodeAt(index);
        objectUrl = URL.createObjectURL(new Blob([bytes], { type: match[1].toLowerCase() }));
        setHref(objectUrl);
      } else {
        const url = new URL(source, window.location.origin);
        if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Unsupported image URL');
        setHref(url.href);
      }
    } catch { setError('This photo could not be opened.'); }
    return () => { if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [source]);

  return <>
    <a href={href || undefined} target="_blank" rel="noopener noreferrer" aria-label={label} aria-disabled={!href} title="Open full photo in a new tab" className={className} onClick={event => { if (!href) event.preventDefault(); }}>{children}</a>
    {error && <p role="alert" className="mt-1 text-xs text-rose-600">{error}</p>}
  </>;
}
