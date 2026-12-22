"use client";

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { fetchApi } from '@/lib/api';

/**
 * Asks signed-in members to accept the current Terms and Privacy Policy when they change
 * (DPDP Act consent record; IT Rules 2021 ask platforms to remind users of their rules).
 * Shown once per policy version; the server records when and which version was accepted.
 */
export default function PolicyBanner() {
    const [show, setShow] = useState(false);
    const [agree, setAgree] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        if (typeof window === 'undefined' || !localStorage.getItem('access_token')) return;
        fetchApi('/users/account/policies/')
            .then((r: { needs_acceptance?: boolean }) => setShow(!!r?.needs_acceptance))
            .catch(() => {});
    }, []);

    if (!show) return null;

    const accept = async () => {
        setBusy(true);
        setError('');
        try {
            await fetchApi('/users/account/policies/', { method: 'POST', body: JSON.stringify({ consent_ai_processing: true }) });
            setShow(false);
        } catch (e: unknown) {
            setError((e instanceof Error && e.message) || 'Something went wrong. Please try again.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <div role="dialog" aria-labelledby="policy-update-title" className="fixed inset-x-0 bottom-0 z-[60] p-3 sm:p-4">
            <div className="mx-auto max-w-2xl rounded-3xl border border-sand-200 bg-white p-5 shadow-xl text-sm text-slate-700">
                <p id="policy-update-title" className="font-semibold text-slate-900">We&apos;ve updated our Terms and Privacy Policy</p>
                <p className="mt-1">
                    They now explain your rights under India&apos;s data protection law, how AI matching uses your answers, reporting and blocking, and our refund rules.
                    Read the <a href="/terms" target="_blank" className="underline">Terms</a>, <a href="/privacy" target="_blank" className="underline">Privacy Policy</a> and <a href="/community-guidelines" target="_blank" className="underline">Community Guidelines</a>.
                </p>
                <label className="mt-3 flex items-start gap-2 cursor-pointer">
                    <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 w-4 h-4 shrink-0" />
                    <span>I am 18 or older, I agree to the updated Terms, and I agree that my quiz answers and searches are processed by AI services (Groq and Google Gemini) to match me.</span>
                </label>
                {error && <p className="mt-2 text-rose-600">{error}</p>}
                <div className="mt-3 flex flex-wrap items-center gap-3">
                    <button onClick={accept} disabled={!agree || busy} className="px-5 py-2.5 rounded-full bg-slate-900 text-white font-semibold disabled:opacity-50">
                        {busy ? 'Saving…' : 'Continue'}
                    </button>
                    <Link href="/profile" className="text-xs text-slate-500 underline">Don&apos;t agree? You can delete your account from your profile.</Link>
                </div>
            </div>
        </div>
    );
}
