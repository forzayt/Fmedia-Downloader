import { useEffect, useState } from 'react';
import { Captions, Film, Image, Music } from 'lucide-react';

const ICONS = { audio: Music, image: Image, subtitle: Captions };

export default function Thumb({ src, kind, children, className = '' }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [src]);
  const Icon = ICONS[kind] || Film;
  return (
    <div className={`thumb ${className}`}>
      {src && !broken ? <img src={src} alt="" loading="lazy" onError={() => setBroken(true)} /> : <Icon size={20} strokeWidth={1.5} />}
      {children}
    </div>
  );
}
