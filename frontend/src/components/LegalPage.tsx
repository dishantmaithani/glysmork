import Logo from '@/components/Logo';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { LEGAL } from '@/lib/legal';
import type { ReactNode } from 'react';

/** Links shown at the bottom of every legal page. */
export const LEGAL_LINKS = [
    { href: '/privacy', label: 'Privacy Policy' },
    { href: '/terms', label: 'Terms of Service' },
    { href: '/refund', label: 'Refund & Cancellation' },
    { href: '/community-guidelines', label: 'Community Guidelines & Safety' },
    { href: '/grievance', label: 'Grievance Officer' },
    { href: '/contact', label: 'Contact Us' },
];

/** Shared layout for the legal pages: logo, title, last-updated date, body, links. */
export default function LegalPage({ title, children, intro }: { title: string; children: ReactNode; intro?: ReactNode }) {
    return (
        <div className="min-h-screen bg-white text-slate-700">
            <div className="max-w-3xl mx-auto px-6 py-12">
                <div className="flex items-center gap-4 mb-12">
                    <Link href="/" className="p-2 rounded-full hover:bg-slate-100 transition-colors" aria-label="Back to home">
                        <ArrowLeft className="w-5 h-5 text-slate-500" />
                    </Link>
                    <Logo size="md" />
                </div>

                <h1 className="text-4xl font-bold text-slate-900 mb-2">{title}</h1>
                <p className="text-[13px] text-slate-500 mb-10 font-medium">Last updated: {LEGAL.lastUpdated}</p>
                {intro && <div className="mb-8 text-sm leading-relaxed text-slate-600">{intro}</div>}

                <div className="legal-body space-y-8 leading-relaxed text-sm text-slate-600">{children}</div>

                <nav className="mt-16 pt-8 border-t border-slate-200 flex flex-wrap justify-center gap-x-5 gap-y-2" aria-label="Legal pages">
                    {LEGAL_LINKS.map(l => (
                        <Link key={l.href} href={l.href} className="text-teal-700 hover:underline text-sm font-medium">{l.label}</Link>
                    ))}
                    <Link href="/" className="text-slate-500 hover:text-slate-700 text-sm font-medium">Back to Home</Link>
                </nav>
            </div>
        </div>
    );
}

/** A numbered section with a heading. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section>
            <h2 className="text-xl font-semibold text-slate-900 mb-3">{title}</h2>
            <div className="space-y-3">{children}</div>
        </section>
    );
}

export function List({ children }: { children: ReactNode }) {
    return <ul className="list-disc ml-6 space-y-2">{children}</ul>;
}

export function B({ children }: { children: ReactNode }) {
    return <strong className="text-slate-800">{children}</strong>;
}

export function Mail({ to }: { to: string }) {
    return <a href={`mailto:${to}`} className="text-teal-700 font-medium hover:underline">{to}</a>;
}
