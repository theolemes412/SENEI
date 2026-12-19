import { useState } from 'react';
import { User } from 'lucide-react';

interface SafeImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  fallbackText?: string;
}

export function SafeImage({ src, alt, className = '', fallbackText }: SafeImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    const initials = (fallbackText || alt || 'S')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase())
      .join('');

    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-[#1A2E6C] to-[#5B21B6] text-white font-display font-semibold select-none ${className}`}
        aria-label={alt}
      >
        {initials ? <span className="text-sm">{initials}</span> : <User className="w-5 h-5 opacity-80" />}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
