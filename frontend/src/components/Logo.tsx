"use client";

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Network } from 'lucide-react';

interface LogoProps {
    size?: 'sm' | 'md' | 'lg';
    showText?: boolean;
    className?: string;
}

const sizes = {
    sm: { tile: 'w-7 h-7 rounded-lg', icon: 'w-3.5 h-3.5', text: 'text-lg' },
    md: { tile: 'w-8 h-8 rounded-xl', icon: 'w-4 h-4', text: 'text-xl' },
    lg: { tile: 'w-10 h-10 rounded-xl', icon: 'w-5 h-5', text: 'text-2xl' },
};

/** The same teal mark and wordmark as the top bar, so every page matches. */
export default function Logo({ size = 'md', showText = true, className = '' }: LogoProps) {
    const s = sizes[size];
    const [href, setHref] = useState('/');

    useEffect(() => {
        if (typeof window !== 'undefined' && localStorage.getItem('user')) {
            setHref('/dashboard');
        }
    }, []);

    return (
        <Link href={href} className={`flex items-center gap-2 ${className}`} aria-label="Glysmork home">
            <span className={`${s.tile} bg-gradient-to-br from-teal-500 to-teal-700 flex items-center justify-center shadow-sm shrink-0`}>
                <Network className={`${s.icon} text-white`} />
            </span>
            {showText && (
                <span className={`font-bold ${s.text} text-slate-900 tracking-tight`}>
                    Glysmork
                </span>
            )}
        </Link>
    );
}
