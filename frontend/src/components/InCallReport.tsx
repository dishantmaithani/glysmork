"use client";

import { useState } from 'react';
import { Flag, X } from 'lucide-react';
import { fetchApi } from '@/lib/api';

const REASONS = [
    'Nudity or sexual act on camera',
    'Blackmail or threatening to share recording',
    'Seems under 18',
    'Harassment or abuse',
    'Scam or asking for money',
    'Hate speech',
    'Something else',
];

/**
 * Report button for the video/voice call screen. Reporting ends the call and, by default,
 * blocks the person so they can't call or be matched with you again.
 */
export default function InCallReport({ username, onDone }: { username: string | null | undefined; onDone: () => void }) {
    const [open, setOpen] = useState(false);
    const [reason, setReason] = useState(REASONS[0]);
    const [block, setBlock] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    if (!username) return null;

    const submit = async () => {
        setBusy(true);
        setError('');
        try {
            await fetchApi(`/users/profile/${encodeURIComponent(username)}/report/`, {
                method: 'POST',
                body: JSON.stringify({ reason: `${reason} (during a call)` }),
            });
            if (block) {
                await fetchApi(`/users/profile/${encodeURIComponent(username)}/block/`, { method: 'POST', body: JSON.stringify({}) }).catch(() => {});
            }
            setOpen(false);
            onDone();
        } catch {
            setError('Could not send the report. End the call and report from the chat menu.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <>
            <button
                onClick={() => setOpen(true)}
                aria-label={`Report ${username}`}
                title="Report"
                className="w-11 h-11 rounded-full flex items-center justify-center bg-black/40 text-white hover:bg-black/55 backdrop-blur-sm transition-colors"
            >
                <Flag className="w-5 h-5" />
            </button>
            {open && (
                <div role="dialog" aria-modal="true" aria-labelledby="incall-report-title" className="fixed inset-0 z-[10003] flex items-center justify-center bg-black/60 p-4" onClick={(e) => e.stopPropagation()}>
                    <div className="w-full max-w-sm rounded-3xl bg-white p-5 text-slate-700 shadow-xl">
                        <div className="flex items-center justify-between">
                            <h2 id="incall-report-title" className="text-lg font-bold text-slate-900">Report {username}</h2>
                            <button onClick={() => setOpen(false)} aria-label="Close" className="rounded-full p-1 hover:bg-slate-100"><X className="w-5 h-5" /></button>
                        </div>
                        <p className="mt-1 text-sm">The call will end. Our team reviews every report. {username} won&apos;t be told who reported them.</p>
                        <select value={reason} onChange={(e) => setReason(e.target.value)} className="mt-3 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
                            {REASONS.map(r => <option key={r}>{r}</option>)}
                        </select>
                        <label className="mt-3 flex items-center gap-2 text-sm cursor-pointer">
                            <input type="checkbox" checked={block} onChange={(e) => setBlock(e.target.checked)} className="w-4 h-4" />
                            Also block {username}
                        </label>
                        {reason.startsWith('Blackmail') && (
                            <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">Don&apos;t pay or send anything. Keep screenshots and call the cyber crime helpline <strong>1930</strong> or visit cybercrime.gov.in.</p>
                        )}
                        {error && <p className="mt-2 text-sm text-rose-600">{error}</p>}
                        <button onClick={submit} disabled={busy} className="mt-4 w-full rounded-full bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">
                            {busy ? 'Sending…' : 'Report and end call'}
                        </button>
                    </div>
                </div>
            )}
        </>
    );
}
