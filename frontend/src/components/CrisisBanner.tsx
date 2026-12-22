"use client";

import { useMemo, useState } from 'react';

/**
 * Shows helplines when recent chat messages mention suicide or self-harm.
 * Members are not counsellors (see Community Guidelines §8), so we point people to real help.
 * Runs only in the browser; nothing is sent anywhere.
 */
const CRISIS_PATTERNS = [
    /\bsuicid/i, /\bkill (my ?self|me)\b/i, /\bend (my|it all|my life)\b/i, /\bwant(ed)? to die\b/i,
    /\bdon'?t want to (live|be alive)\b/i, /\bself[- ]?harm/i, /\bcut(ting)? my(self)?\b/i, /\bno reason to live\b/i,
    // Hindi / Hinglish
    /\bmarna chah(ta|ti|te)\b/i, /\bmar jaa?(na|un|oon)\b/i, /\bkhud ?kushi\b/i, /\baatm ?hatya\b/i, /\bjeena nahi\b/i,
    /आत्महत्या/, /मरना चाह/, /जीना नहीं/, /ख़ुदकुशी|खुदकुशी/,
];

export function mentionsCrisis(texts: string[]): boolean {
    return texts.some(t => typeof t === 'string' && CRISIS_PATTERNS.some(p => p.test(t)));
}

export default function CrisisBanner({ texts }: { texts: string[] }) {
    const [dismissed, setDismissed] = useState(false);
    const show = useMemo(() => mentionsCrisis(texts.slice(-20)), [texts]);
    if (!show || dismissed) return null;
    return (
        <div role="alert" className="mx-4 my-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <div className="flex items-start justify-between gap-3">
                <div>
                    <p className="font-semibold">If you or someone here is thinking about suicide or self-harm, you don&apos;t have to handle it alone.</p>
                    <p className="mt-1">
                        Call <a href="tel:14416" className="font-bold underline">Tele-MANAS 14416</a> (free, 24x7, Government of India)
                        or <a href="tel:9152987821" className="font-bold underline">iCall 9152987821</a>. In an emergency, call <a href="tel:112" className="font-bold underline">112</a>.
                    </p>
                    <p className="mt-1 text-xs text-amber-800">Members of Glysmork are not counsellors.</p>
                </div>
                <button onClick={() => setDismissed(true)} aria-label="Dismiss" className="shrink-0 rounded-full px-2 py-1 hover:bg-amber-100">✕</button>
            </div>
        </div>
    );
}
