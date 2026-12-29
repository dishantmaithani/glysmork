"use client";

import { useEffect } from 'react';

/** Turns on the offline page (public/sw.js). */
export default function ServiceWorker() {
    useEffect(() => {
        if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
            navigator.serviceWorker.register('/sw.js').catch(() => {});
        }
    }, []);
    return null;
}
