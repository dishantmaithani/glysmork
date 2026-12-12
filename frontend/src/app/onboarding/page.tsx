"use client";

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Loader2, Sparkles, X, Search, Users, FileText, Clock } from 'lucide-react';
import { fetchApi } from '@/lib/api';
import Logo from '@/components/Logo';

type Message = { role: 'model' | 'user'; text: string };

const getOnboardingUrl = () => {
    if (typeof window !== 'undefined') {
        const hostname = window.location.hostname;
        if (hostname !== 'localhost' && hostname !== '127.0.0.1' && !hostname.startsWith('192.168.')) {
            return process.env.NEXT_PUBLIC_ONBOARDING_URL || 'https://api.glysmork.com';
        }
    }
    return process.env.NEXT_PUBLIC_ONBOARDING_URL || 'http://localhost:8081';
};

const ONBOARDING_URL = getOnboardingUrl();

// The onboarding service requires the same sign-in token as the main API.
const onboardingHeaders = (): Record<string, string> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const token = typeof window !== 'undefined' ? localStorage.getItem('access_token') : null;
    if (token) headers['Authorization'] = `Bearer ${token}`;
    return headers;
};

const TOTAL = 6;        // the chat ends after this many answers (the server enforces it too)
const MIN_TO_FINISH = 3; // "Finish now" appears after this many answers

const getUsername = () => {
    try { return JSON.parse(localStorage.getItem('user') || '{}')?.username ?? null; }
    catch { return null; }
};

export default function OnboardingChat() {
    const router = useRouter();
    const [started, setStarted] = useState(false);
    const [messages, setMessages] = useState<Message[]>([]);
    const [input, setInput] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [lastFailed, setLastFailed] = useState<Message[] | null>(null);
    const [building, setBuilding] = useState(false);
    const bottomRef = useRef<HTMLDivElement | null>(null);
    const inputRef = useRef<HTMLInputElement | null>(null);

    const answers = messages.filter(m => m.role === 'user').length;

    useEffect(() => {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages, loading, error]);

    // Signed out → sign in. Profile already built (and not a retake) → dashboard.
    useEffect(() => {
        const username = getUsername();
        if (!username) { window.location.href = '/login'; return; }
        const isRetake = new URLSearchParams(window.location.search).get('retake') === 'true';
        if (isRetake) return;
        fetchApi(`/users/profile/${username}/`)
            .then(data => {
                if (data?.psychological_profile && Object.keys(data.psychological_profile).length > 0) {
                    window.location.href = '/dashboard';
                }
            })
            .catch(() => { });
    }, []);

    const skip = () => router.push('/dashboard');

    const askAI = async (msgs: Message[]) => {
        setLoading(true);
        setError(null);
        try {
            const lastUser = [...msgs].reverse().find(m => m.role === 'user');
            const res = await fetch(`${ONBOARDING_URL}/onboarding/chat`, {
                method: 'POST',
                headers: onboardingHeaders(),
                body: JSON.stringify({
                    message: lastUser?.text || '',
                    conversation_history: msgs.map(m => ({ role: m.role, content: m.text })),
                }),
            });
            if (res.status === 401) {
                setError('Your sign-in has expired. Please sign in again.');
                setLastFailed(null);
                return;
            }
            if (!res.ok) throw new Error(String(res.status));
            const data = await res.json();

            if (data.is_complete) {
                buildProfile(msgs);
            } else {
                setMessages([...msgs, { role: 'model', text: data.reply }]);
                setTimeout(() => inputRef.current?.focus(), 50);
            }
        } catch {
            setError("The AI didn't answer. Check your internet and try again.");
            setLastFailed(msgs);
        } finally {
            setLoading(false);
        }
    };

    const start = () => {
        setStarted(true);
        askAI([]);
    };

    const send = () => {
        const text = input.trim();
        if (!text || loading) return;
        setInput('');
        const next: Message[] = [...messages, { role: 'user', text }];
        setMessages(next);
        askAI(next);
    };

    const buildProfile = async (msgs: Message[]) => {
        setBuilding(true);
        try {
            try {
                await fetch(`${ONBOARDING_URL}/onboarding/extract`, {
                    method: 'POST',
                    headers: onboardingHeaders(),
                    body: JSON.stringify({ full_conversation_history: msgs.map(m => ({ role: m.role, content: m.text })) }),
                });
            } catch (e) {
                console.error('Extraction failed (not blocking):', e);
            }

            const answersById: Record<string, string> = {};
            msgs.forEach((m, i) => { if (m.role === 'user') answersById[`q${i}`] = m.text; });

            // The analysis can be briefly unavailable (AI rate limits), so try a few times.
            let analyzed = false;
            let limitHit = false;
            for (let attempt = 0; attempt < 3 && !analyzed; attempt++) {
                try {
                    await fetchApi(`/users/onboarding/analyze/`, {
                        method: 'POST',
                        body: JSON.stringify({ answers: answersById, connection_preferences: {}, interests: [], expertise: [] }),
                    });
                    analyzed = true;
                } catch (e) {
                    if (String((e as Error)?.message || '').includes('twice a week')) { limitHit = true; break; }
                    if (attempt < 2) await new Promise(r => setTimeout(r, 6000));
                }
            }
            if (!analyzed) {
                alert(limitHit
                    ? "You can redo this chat twice a week, and you've used both. Your old profile is kept."
                    : "We couldn't finish building your profile right now. You can try again from your profile page. This try wasn't counted.");
            }
        } finally {
            window.location.href = '/dashboard';
        }
    };

    // ---------- Building screen ----------
    if (building) {
        return (
            <div className="min-h-screen bg-glysmork flex flex-col items-center justify-center px-6 text-center">
                <Loader2 className="w-10 h-10 text-teal-700 animate-spin" />
                <h1 className="mt-5 text-xl font-semibold text-slate-900">Building your profile…</h1>
                <p className="mt-1 text-sm text-slate-600">This takes about 20 seconds. Please keep this page open.</p>
            </div>
        );
    }

    return (
        <div className="fixed inset-0 flex flex-col bg-glysmork text-slate-900">
            {/* Top bar */}
            <div className="w-full max-w-2xl mx-auto px-4 sm:px-6 pt-4 flex items-center justify-between">
                <Logo size="sm" />
                <button
                    onClick={skip}
                    className="flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 px-3 py-2 rounded-full bg-white/80 border border-sand-200"
                >
                    Skip for now <X className="w-4 h-4" />
                </button>
            </div>

            {!started ? (
                /* ---------- Intro: what is this ---------- */
                <div className="flex-1 overflow-y-auto">
                    <div className="w-full max-w-xl mx-auto px-4 sm:px-6 py-8 sm:py-14">
                        <div className="bg-white rounded-3xl border border-sand-200 p-6 sm:p-8 shadow-sm fade-up">
                            <div className="w-11 h-11 rounded-2xl bg-mint-100 text-teal-700 flex items-center justify-center">
                                <Sparkles className="w-5 h-5" />
                            </div>
                            <h1 className="rise mt-4 text-2xl sm:text-3xl font-semibold tracking-tight">
                                Let&apos;s get to know you
                            </h1>
                            <p className="mt-2 text-slate-600">
                                A short chat with our AI. It asks a few simple questions about you and the people you want to meet.
                            </p>

                            <div className="mt-6 grid gap-3">
                                <div className="flex gap-3 items-start">
                                    <Clock className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
                                    <p className="text-sm text-slate-700"><b>About 3 minutes</b>, {TOTAL} questions at most. Short answers are fine.</p>
                                </div>
                                <div className="flex gap-3 items-start">
                                    <Users className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
                                    <p className="text-sm text-slate-700">Turns on <b>Match by my profile</b>, which finds people like you.</p>
                                </div>
                                <div className="flex gap-3 items-start">
                                    <Search className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
                                    <p className="text-sm text-slate-700">Makes <b>Smart Search</b> results fit you better.</p>
                                </div>
                                <div className="flex gap-3 items-start">
                                    <FileText className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
                                    <p className="text-sm text-slate-700">Writes a short <b>summary of you</b> for your profile.</p>
                                </div>
                            </div>

                            <button
                                onClick={start}
                                className="mt-7 w-full py-3.5 rounded-2xl bg-coral-700 hover:bg-coral-800 text-white font-semibold flex items-center justify-center gap-2 transition-colors"
                            >
                                Start the chat <ArrowRight className="w-4 h-4" />
                            </button>
                            <button
                                onClick={skip}
                                className="mt-2 w-full py-3 rounded-2xl text-slate-600 hover:text-slate-900 text-sm font-medium"
                            >
                                Skip for now
                            </button>
                            <p className="mt-3 text-xs text-slate-500 text-center">
                                If you skip, you can still use Smart Search and Roulette. Do the chat later from your profile page.
                            </p>
                        </div>
                    </div>
                </div>
            ) : (
                <>
                    {/* Progress */}
                    <div className="w-full max-w-2xl mx-auto px-4 sm:px-6 pt-4">
                        <div className="flex justify-between items-center text-xs font-medium text-slate-600 mb-1.5">
                            <span>{answers < TOTAL ? `Question ${answers + 1} of ${TOTAL}` : 'Done'}</span>
                            {answers >= MIN_TO_FINISH && !loading && (
                                <button onClick={() => buildProfile(messages)} className="text-teal-700 hover:text-teal-900 font-semibold">
                                    Finish now
                                </button>
                            )}
                        </div>
                        <div className="h-1.5 bg-white/70 rounded-full overflow-hidden">
                            <div className="h-full bg-teal-600 transition-all duration-500" style={{ width: `${Math.min(100, (answers / TOTAL) * 100)}%` }} />
                        </div>
                    </div>

                    {/* Chat */}
                    <div className="flex-1 w-full max-w-2xl mx-auto px-4 sm:px-6 py-5 flex flex-col gap-4 overflow-y-auto no-scrollbar">
                        {messages.map((m, i) => (
                            <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                                <div className={`max-w-[85%] px-4 py-3 text-[15px] leading-relaxed rounded-2xl ${m.role === 'user'
                                    ? 'bg-teal-800 text-white rounded-tr-md'
                                    : 'bg-white border border-sand-200 text-slate-800 rounded-tl-md shadow-sm'
                                    }`}>
                                    {m.text}
                                </div>
                            </div>
                        ))}

                        {loading && (
                            <div className="flex justify-start">
                                <div className="bg-white border border-sand-200 px-4 py-3 rounded-2xl rounded-tl-md shadow-sm flex gap-1.5 items-center" aria-label="AI is typing">
                                    <span className="w-1.5 h-1.5 rounded-full bg-teal-600 animate-bounce" />
                                    <span className="w-1.5 h-1.5 rounded-full bg-teal-600 animate-bounce [animation-delay:150ms]" />
                                    <span className="w-1.5 h-1.5 rounded-full bg-teal-600 animate-bounce [animation-delay:300ms]" />
                                </div>
                            </div>
                        )}

                        {error && (
                            <div className="bg-peach-50 border border-peach-200 rounded-2xl p-4 text-sm text-slate-800">
                                {error}
                                <div className="mt-3 flex gap-2">
                                    {lastFailed ? (
                                        <button onClick={() => askAI(lastFailed)} className="px-4 py-2 rounded-xl bg-teal-900 text-white font-medium">Try again</button>
                                    ) : (
                                        <button onClick={() => { window.location.href = '/login'; }} className="px-4 py-2 rounded-xl bg-teal-900 text-white font-medium">Sign in</button>
                                    )}
                                    <button onClick={skip} className="px-4 py-2 rounded-xl bg-white border border-sand-200 font-medium">Skip for now</button>
                                </div>
                            </div>
                        )}
                        <div ref={bottomRef} />
                    </div>

                    {/* Input */}
                    <div className="w-full max-w-2xl mx-auto px-4 sm:px-6 pb-6">
                        <div className="flex items-center gap-2 bg-white border border-sand-200 rounded-full p-1.5 pl-5 shadow-sm focus-within:border-teal-600">
                            <input
                                ref={inputRef}
                                type="text"
                                value={input}
                                onChange={e => setInput(e.target.value)}
                                onKeyDown={e => e.key === 'Enter' && send()}
                                placeholder="Type your answer…"
                                disabled={loading || !!error}
                                aria-label="Your answer"
                                className="flex-1 bg-transparent text-[15px] placeholder-slate-400 focus:outline-none disabled:opacity-50"
                            />
                            <button
                                onClick={send}
                                disabled={!input.trim() || loading || !!error}
                                aria-label="Send"
                                className="w-11 h-11 bg-coral-700 hover:bg-coral-800 rounded-full flex items-center justify-center disabled:opacity-40 transition-colors"
                            >
                                <ArrowRight className="w-5 h-5 text-white" />
                            </button>
                        </div>
                        <p className="mt-2 text-center text-xs text-slate-500">Short answers are fine.</p>
                    </div>
                </>
            )}
        </div>
    );
}
