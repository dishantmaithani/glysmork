"use client";

import { useEffect, useState } from 'react';

/**
 * Shows example searches in an empty search box, one after another. Each one
 * "writes itself in" with a short CSS animation (see .type-reveal), so the page
 * does one tiny update every few seconds instead of one per letter. It stops
 * while the box has text in it, and while the tab is in the background.
 */
export default function AnimatedPlaceholder({ examples, active, className = '' }: { examples: string[]; active: boolean; className?: string }) {
    const [i, setI] = useState(0);

    useEffect(() => {
        if (!active || examples.length < 2) return;
        const t = setInterval(() => {
            if (!document.hidden) setI(n => (n + 1) % examples.length);
        }, 3600);
        return () => clearInterval(t);
    }, [active, examples.length]);

    if (!active) return null;
    return (
        <span aria-hidden className={`pointer-events-none select-none ${className}`}>
            {/* key restarts the reveal animation for each new example */}
            <span key={i} className="type-reveal inline-block max-w-full truncate align-bottom">
                {examples[i % examples.length]}
            </span>
        </span>
    );
}
