"use client";

import { useState } from 'react';
import { fetchApi, API_BASE_URL } from '@/lib/api';

/**
 * "Delete my account" (DPDP Act: right to erasure and to withdraw consent).
 * The user must type their username to confirm. See DeleteAccountView on the server
 * and section 7 of the Privacy Policy for exactly what is erased and what is kept.
 */
export default function DeleteAccount({ username }: { username: string }) {
    const [open, setOpen] = useState(false);
    const [confirm, setConfirm] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [exporting, setExporting] = useState(false);
    const [exportError, setExportError] = useState('');

    // "Download my data" (DPDP Act right to a summary of your personal data)
    const downloadData = async () => {
        setExporting(true);
        setExportError('');
        try {
            const res = await fetch(`${API_BASE_URL}/users/account/export/`, {
                headers: { Authorization: `Bearer ${localStorage.getItem('access_token') || ''}` },
            });
            if (!res.ok) throw new Error(String(res.status));
            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `glysmork-my-data-${username}.json`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch {
            setExportError('Could not download your data. Please try again.');
        } finally {
            setExporting(false);
        }
    };

    const deleteAccount = async () => {
        setBusy(true);
        setError('');
        try {
            await fetchApi('/users/account/delete/', {
                method: 'POST',
                body: JSON.stringify({ confirm }),
            });
            localStorage.removeItem('user');
            localStorage.removeItem('access_token');
            localStorage.removeItem('refresh_token');
            window.location.href = '/?account_deleted=1';
        } catch (e: unknown) {
            setError((e instanceof Error && e.message) || 'Could not delete your account. Please try again or email us.');
            setBusy(false);
        }
    };

    return (
        <>
        <section className="mt-10 rounded-3xl border border-sand-200 bg-white p-6">
            <h3 className="font-semibold text-slate-900">Your data</h3>
            <p className="text-sm text-slate-600 mt-1">
                Download a copy of everything Glysmork holds about you: your account, profile, AI summary, messages you sent, connections and payments.
            </p>
            <button onClick={downloadData} disabled={exporting} className="mt-4 px-5 py-2.5 rounded-full border border-slate-300 text-slate-800 text-sm font-semibold hover:bg-slate-50 disabled:opacity-60">
                {exporting ? 'Preparing…' : 'Download my data'}
            </button>
            {exportError && <p className="mt-2 text-sm text-rose-600">{exportError}</p>}
        </section>
        <section className="mt-6 rounded-3xl border border-rose-200 bg-white p-6">
            <h3 className="font-semibold text-slate-900">Delete my account</h3>
            <p className="text-sm text-slate-600 mt-1">
                This closes your account straight away and erases your profile, photo, quiz answers and AI summary. Messages you already sent stay with the people you sent them to, under an anonymous name. Payment records are kept as tax law requires.{' '}
                <a href="/privacy" className="underline">Details</a>
            </p>
            {!open ? (
                <button onClick={() => setOpen(true)} className="mt-4 px-5 py-2.5 rounded-full border border-rose-300 text-rose-700 text-sm font-semibold hover:bg-rose-50">
                    Delete my account
                </button>
            ) : (
                <div className="mt-4 space-y-3 max-w-sm">
                    <label className="block text-sm text-slate-700">
                        Type <strong>{username}</strong> to confirm. This can&apos;t be undone.
                        <input
                            value={confirm}
                            onChange={(e) => setConfirm(e.target.value)}
                            autoComplete="off"
                            className="mt-1 w-full border border-sand-200 rounded-lg px-3 py-2"
                        />
                    </label>
                    {error && <p className="text-sm text-rose-600">{error}</p>}
                    <div className="flex gap-2">
                        <button
                            onClick={deleteAccount}
                            disabled={busy || confirm.trim() !== username}
                            className="px-5 py-2.5 rounded-full bg-rose-600 text-white text-sm font-semibold disabled:opacity-50"
                        >
                            {busy ? 'Deleting…' : 'Delete forever'}
                        </button>
                        <button onClick={() => { setOpen(false); setConfirm(''); }} className="px-5 py-2.5 rounded-full border border-sand-200 text-sm">
                            Cancel
                        </button>
                    </div>
                </div>
            )}
        </section>
        </>
    );
}
