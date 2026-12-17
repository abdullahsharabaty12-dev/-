import { useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import { resolveAssetUrl } from '../lib/api.ts';

interface ImageWithFallbackProps {
  src?: string | null;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  iconSize?: number;
}

export function ImageWithFallback({
  src,
  alt,
  className = '',
  fallbackLabel,
  iconSize = 24,
}: ImageWithFallbackProps) {
  const [failed, setFailed] = useState(false);
  const resolvedSrc = resolveAssetUrl(src);

  useEffect(() => {
    setFailed(false);
  }, [resolvedSrc]);

  if (!resolvedSrc || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#F3F0EA] text-[#8C857B] ${className}`}
        aria-label={alt}
      >
        <Package size={iconSize} strokeWidth={1.5} />
        {fallbackLabel ? (
          <span className="mt-1.5 px-2 text-center text-[11px] font-medium line-clamp-1">
            {fallbackLabel}
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
