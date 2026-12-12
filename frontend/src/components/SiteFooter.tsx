"use client";

import { usePathname } from 'next/navigation';

/**
 * The small footer under every page. Chat and call screens fill the whole
 * screen, so the footer is left out there (it used to hang below the message
 * box and made the page scroll).
 */
export default function SiteFooter() {
    const pathname = usePathname() || '';
    const fullScreen = /^\/messages\/.+/.test(pathname) || pathname.startsWith('/chat/') || pathname.startsWith('/video-match') || pathname.startsWith('/onboarding');
    if (fullScreen) return null;
    return (
        <footer className="w-full py-4 px-6 text-center text-xs font-medium bg-white border-t border-sand-200 flex flex-wrap justify-center gap-x-6 gap-y-1 mt-auto shrink-0 relative z-40">
            <a href="/privacy" className="text-slate-600 hover:text-black transition-colors whitespace-nowrap">Privacy Policy</a>
            <a href="/terms" className="text-slate-600 hover:text-black transition-colors whitespace-nowrap">Terms of Service</a>
            <span className="text-slate-500" suppressHydrationWarning>© {new Date().getFullYear()} Glysmork</span>
        </footer>
    );
}
