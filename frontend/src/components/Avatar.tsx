"use client";

import { useState } from 'react';
import { getMediaUrl } from '@/lib/api';

const TONES = [
    'bg-teal-700 text-white',
    'bg-peach-200 text-coral-900',
    'bg-amber-200 text-amber-900',
    'bg-mint-200 text-teal-900',
];

/** The same person always gets the same colour, on every page. */
export function avatarTone(name: string): string {
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return TONES[h % TONES.length];
}

/**
 * A person's picture, or their initial on a palette colour when there is no
 * picture (or it fails to load).
 */
export default function Avatar({ name, image, className = 'w-12 h-12 text-lg' }: { name: string; image?: string | null; className?: string }) {
    const [failed, setFailed] = useState(false);
    const src = image && !failed ? getMediaUrl(image) : '';
    return (
        <span className={`rounded-full overflow-hidden shrink-0 flex items-center justify-center font-semibold ${src ? 'bg-sand-100' : avatarTone(name)} ${className}`}>
            {src ? (
                <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} className="w-full h-full object-cover" />
            ) : (
                (name || '?').charAt(0).toUpperCase()
            )}
        </span>
    );
}
