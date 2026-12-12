"use client";

import { useState, useEffect, useRef } from 'react';
import { fetchApi } from '@/lib/api';
import { Zap, Shuffle, ArrowUpRight, User, LogOut, AlertTriangle, MessageSquare, Phone, Video, Bell, Clock, Users } from 'lucide-react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import Header from '@/components/Header';
import { useNotification } from '@/components/NotificationProvider';
import { useCall } from '@/components/CallProvider';

// ── Daily search quota display ────────────────────────────────────────────────
// Numbers come from the server (`profile.quota`, see users/quota.py) so the limits,
// the daily reset and premium status always match what the backend enforces.
type QuotaItem = { used: number; limit: number | null; remaining: number | null };
type Quota = { is_premium: boolean; ai: QuotaItem; standard: QuotaItem; roulette: QuotaItem };

function getQuota(profile: any): Quota | null {
    if (!profile) return null;
    if (profile.quota) return profile.quota as Quota;
    // Fallback for an older API that doesn't send `quota` yet
    const prem = profile.is_premium === true;
    const mk = (used: number, limit: number | null): QuotaItem =>
        ({ used, limit, remaining: limit === null ? null : Math.max(0, limit - used) });
    return {
        is_premium: prem,
        ai: mk(profile.daily_ai_llm_searches || 0, prem ? 40 : 4),
        standard: mk(profile.daily_standard_searches || 0, prem ? 100 : 4),
        roulette: mk(profile.daily_roulette_searches || 0, prem ? null : 20),
    };
}

function QuotaRow({ label, item, barClass, compact }: { label: string; item: QuotaItem; barClass: string; compact: boolean }) {
    const unlimited = item.limit === null;
    const pct = unlimited ? 100 : Math.max(0, Math.min(100, ((item.remaining ?? 0) / (item.limit || 1)) * 100));
    return (
        <div className={compact ? 'space-y-1' : 'mb-4 last:mb-0'}>
            <div className={`flex justify-between items-center ${compact ? 'text-xs' : 'mb-2'}`}>
                <span className={compact ? 'text-slate-500 font-medium' : 'text-[10px] font-black text-slate-500 uppercase tracking-widest'}>{label}</span>
                <span className={compact ? 'font-bold text-slate-700' : 'text-sm font-bold text-slate-800'}>
                    {unlimited ? 'Unlimited' : `${item.remaining} / ${item.limit}${compact ? ' left' : ''}`}
                </span>
            </div>
            <div className={`w-full rounded-full ${compact ? 'bg-slate-100 h-1' : 'bg-slate-200 h-1.5'}`}>
                <div className={`${barClass} rounded-full transition-all duration-500 ${compact ? 'h-1' : 'h-1.5'}`} style={{ width: `${pct}%` }} />
            </div>
        </div>
    );
}

function QuotaBars({ profile, compact = false }: { profile: any; compact?: boolean }) {
    const q = getQuota(profile);
    if (!q) return null;
    return (
        <>
            <QuotaRow label="Smart Searches" item={q.ai} barClass="bg-sky-500" compact={compact} />
            <QuotaRow label="Profile Matches" item={q.standard} barClass="bg-violet-500" compact={compact} />
            <QuotaRow label="Roulette Matches" item={q.roulette} barClass="bg-green-500" compact={compact} />
        </>
    );
}

export default function Dashboard() {
    const [isMatching, setIsMatching] = useState(false);
    const [intent, setIntent] = useState('');
    const [username, setUsername] = useState<string | null>(null);
    const [searchingIntent, setSearchingIntent] = useState<string | null>(null);
    const [exitNotification, setExitNotification] = useState<string | null>(null);
    const [ringingUsername, setRingingUsername] = useState<string | null>(null);
    const [offerOfflinePrompt, setOfferOfflinePrompt] = useState(false);
    const [pendingIntent, setPendingIntent] = useState<string | null>(null);
    const [profile, setProfile] = useState<any>(null);

    const [pollRef, setPollRef] = useState<ReturnType<typeof setInterval> | null>(null);
    const { sendSignal, onlineStatus } = useNotification();
    // Live-socket status for the polling timers below (read via ref, not as an effect dependency)
    const socketOnlineRef = useRef(onlineStatus);
    socketOnlineRef.current = onlineStatus;
    const { startCall, endCall, callState } = useCall();
    const [onlineCount, setOnlineCount] = useState<number>(0);
    const [totalUsers, setTotalUsers] = useState<number>(0);
    const [friendRequested, setFriendRequested] = useState<Set<string>>(new Set());
    const [chatNotifs, setChatNotifs] = useState<{ id: number; sender: string; message: string; room_name: string; isFriend?: boolean; isPending?: boolean; isReceivedRequest?: boolean }[]>([]);
    const shownNotifsRef = useRef<Set<number>>(new Set());

    // Matchmaking Filters & Modes
    const [isOffline, setIsOffline] = useState(false);
    const [modePref, setModePref] = useState<'chat' | 'video'>('chat');
    const [languageFilter, setLanguageFilter] = useState<string[]>([]);
    const [genderFilter, setGenderFilter] = useState<string>('A');
    const [showFilters, setShowFilters] = useState(false);

    const isInitialMountIntent = useRef(true);
    const matchLockRef = useRef(false);
    const lastClickTimeRef = useRef(0);

    // Re-read the profile (incl. server-computed search quota). Called on load, after every
    // search attempt and when the tab regains focus — before, the numbers were fetched once
    // and never updated after a search.
    const refreshProfile = () => {
        fetchApi(`/users/profile/`)
            .then(data => setProfile(data))
            .catch(err => console.error("Profile fetch error:", err));
    };

    useEffect(() => {
        const onFocus = () => { if (document.visibilityState === 'visible') refreshProfile(); };
        document.addEventListener('visibilitychange', onFocus);
        return () => document.removeEventListener('visibilitychange', onFocus);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        if (isInitialMountIntent.current) {
            isInitialMountIntent.current = false;
            return;
        }
        if (searchingIntent) {
            sessionStorage.setItem('glysmork_searching_intent', searchingIntent);
        } else {
            sessionStorage.removeItem('glysmork_searching_intent');
        }
    }, [searchingIntent]);

    // Restore search state on mount
    useEffect(() => {
        try {
            const storedIntent = sessionStorage.getItem('glysmork_searching_intent');
            if (storedIntent) setSearchingIntent(storedIntent);
        } catch { }
    }, []);

    useEffect(() => {
        const u = localStorage.getItem('user');
        if (!u) {
            window.location.href = '/login';
            return;
        }

        // Check for exit notification from chat
        const params = new URLSearchParams(window.location.search);
        if (params.get('exit') === 'partner') {
            setExitNotification("Connection severed by partner.");
            // Clear the URL param without refreshing
            window.history.replaceState({}, '', '/dashboard');
            setTimeout(() => setExitNotification(null), 5000);
        }
        try {
            const userData = JSON.parse(u);
            setUsername(userData.username);
            
            // NEW: Fetch full profile for subscription info
            refreshProfile();
        } catch (e) {
            console.error("Failed to parse user data");
            window.location.href = '/login';
        }
    }, []);

    const handleLogout = () => {
        localStorage.removeItem('user');
        localStorage.removeItem('access_token');
        localStorage.removeItem('refresh_token');
        window.location.href = '/login?logout=true';
    };

    useEffect(() => {
        // Fetch online count
        const fetchOnline = async () => {
            try {
                const data = await fetchApi('/users/online-count/');
                setOnlineCount(data.online_count);
                setTotalUsers(data.total_users);
            } catch (err: any) {
                // (fetchApi already sends you to /login on 401. Before, ANY 404 here logged you out.)
                console.error("Online count fetch failed:", err);
            }
            // Heartbeat only when the live socket is down — while it's connected, its 30 s
            // ping already keeps last_seen fresh on the server.
            const u = getUsername();
            if (u && !socketOnlineRef.current) {
                try {
                    await fetchApi('/users/heartbeat/', { method: 'POST', body: JSON.stringify({}) });
                } catch (err: any) {
                    console.error("Heartbeat failed", err);
                }
            }
        };
        fetchOnline();
        const onlineInterval = setInterval(fetchOnline, 30000);

        const fetchNotifs = async () => {
            const u = getUsername();
            if (!u) return;
            try {
                const data = await fetchApi(`/matchmaking/notifications/`);
                if (data.notifications?.length > 0) {
                    const shownIds = JSON.parse(sessionStorage.getItem('shownDashboardNotifs') || '[]');
                    const unshown = data.notifications.filter((n: any) => !shownIds.includes(n.id));

                    if (unshown.length > 0) {
                            const now = new Date().getTime();
                            const freshNotifs = unshown.filter((n: any) => {
                                const createdAt = new Date(n.created_at).getTime();
                                return (now - createdAt) < 60000; // Only show toast if < 60s old
                            });

                            if (freshNotifs.length > 0) {
                                // Friends list only when there's something to label
                                // (before: fetched on every poll, even with nothing new)
                                const friendData = await fetchApi(`/matchmaking/friends/`).catch(() => ({ friends: [], sent: [], received: [] }));
                                // Annotate fresh notifs with friendship status
                                const annotated = freshNotifs.map((n: any) => {
                                    const isFriend = friendData.friends?.some((f: any) => (f.username === n.sender || f === n.sender));
                                    const isPending = friendData.sent?.some((f: any) => (f.username === n.sender || f === n.sender));
                                    const isReceivedRequest = friendData.received?.some((f: any) => (f.username === n.sender || f === n.sender));
                                    return { ...n, isFriend, isPending, isReceivedRequest };
                                });

                                setChatNotifs(prev => [...prev, ...annotated]);
                                setTimeout(() => {
                                    setChatNotifs(prev => prev.filter(n => !annotated.find((nn: any) => nn.id === n.id)));
                                }, 8000);
                            }

                            // Mark all as shown so they don't pop up again even if stale
                            const newShownIds = [...shownIds, ...unshown.map((n: any) => n.id)];
                            sessionStorage.setItem('shownDashboardNotifs', JSON.stringify(newShownIds));
                        }
                    }
            } catch (err: any) {
                console.error("Notification fetch failed", err);
            }
        };
        fetchNotifs();
        // every 15 s (was 5 s); new messages also arrive instantly over the live socket
        const notifInterval = setInterval(fetchNotifs, 15000);



        return () => {
            clearInterval(onlineInterval);
            clearInterval(notifInterval);

        };
    }, []);


    const getUsername = () => {
        try {
            const u = localStorage.getItem('user');
            return u ? JSON.parse(u)?.username : null;
        } catch { return null; }
    };

    const handleToggleOfflineSearch = async () => {
        if (!profile) return;
        const newStatus = !profile.available_for_offline_search;
        setProfile({ ...profile, available_for_offline_search: newStatus });
        try {
            await fetchApi(`/users/profile/`, {
                method: 'PATCH',
                body: JSON.stringify({ available_for_offline_search: newStatus })
            });
        } catch (err) {
            console.error("Failed to update offline search preference", err);
            setProfile({ ...profile, available_for_offline_search: !newStatus });
        }
    };

    const stopPolling = () => {
        if (pollRef) clearInterval(pollRef);
        setPollRef(null);
        setSearchingIntent(null);
        setIsMatching(false);
        matchLockRef.current = false;
    };

    const showNotification = (msg: string) => {
        setExitNotification(msg);
        setTimeout(() => setExitNotification(null), 5000);
    };

    const pollForMatch = (intentText: string) => {
        const tryMatch = async () => {
            try {
                const response = await fetchApi('/matchmaking/join/', {
                    method: 'POST',
                    body: JSON.stringify({
                        intent: intentText,
                        username: getUsername(),
                        is_offline: isOffline,
                        mode: isOffline ? 'chat' : modePref,
                        language_filter: languageFilter,
                        gender_filter: genderFilter,
                        is_polling: true
                    })
                });
                if (response.match_found || response.room_name) {
                    stopPolling();
                    window.location.href = `/chat/room?id=${response.room_name}&mode=${response.mode || modePref}`;
                } else if (response.status === 'discovery_results') {
                    stopPolling();
                    sessionStorage.setItem('glysmork_discovery_results', JSON.stringify(response.results));
                    sessionStorage.setItem('glysmork_searching_intent', intentText);
                    window.location.href = '/discovery';
                } else if (response.status === 'offline_activated') {
                    stopPolling();
                    setIsOffline(false);
                    showNotification(response.message);
                } else if (response.status === 'quota_exceeded') {
                    stopPolling();
                    showNotification("Free limit reached! Consider subscribing or upgrading your plan.");
                } else if (response.status === 'no_results') {
                    stopPolling();
                    showNotification(response.message);
                }
            } catch {
                stopPolling();
            }
        };
        // Poll every 3s
        const p = setInterval(tryMatch, 3000);
        setPollRef(p);
    };

    const startPersonaMatch = async (forceOffline: boolean = false, isRetry: boolean = false) => {
        const now = Date.now();
        if (!isRetry && now - lastClickTimeRef.current < 1500) {
            showNotification("Please wait a moment before trying again.");
            return;
        }
        lastClickTimeRef.current = now;
        if (isMatching || matchLockRef.current) return;
        matchLockRef.current = true;
        setIsMatching(true);
        const intentText = "Persona Match";
        try {
            const response = await fetchApi('/matchmaking/join/', {
                method: 'POST',
                body: JSON.stringify({
                    intent: intentText,
                    username: getUsername(),
                    is_offline: forceOffline || isOffline,
                    mode: (forceOffline || isOffline) ? 'chat' : modePref,
                    language_filter: languageFilter,
                    gender_filter: genderFilter,
                    is_polling: isRetry
                })
            });
            refreshProfile();
            // Persona Match now returns a ranked list of people similar to YOUR profile
            // (like Smart Search) instead of randomly pairing you with whoever clicked it.
            if (response.status === 'discovery_results') {
                if (response.message) sessionStorage.setItem('glysmork_discovery_notice', response.message);
                sessionStorage.setItem('glysmork_discovery_results', JSON.stringify(response.results));
                sessionStorage.setItem('glysmork_searching_intent', 'People like you');
                window.location.href = '/discovery';
            } else if (response.status === 'no_online_users') {
                setPendingIntent(intentText);
                setOfferOfflinePrompt(true);
            } else if (response.status === 'offline_activated') {
                setIsOffline(false);
                showNotification(response.message);
            } else if (response.status === 'needs_onboarding') {
                showNotification(response.message);
                setTimeout(() => { window.location.href = '/onboarding?retake=true'; }, 1800);
            } else if (response.status === 'quota_exceeded') {
                showNotification("Free limit reached! Consider subscribing or upgrading your plan.");
            } else if (response.status === 'no_results') {
                showNotification(response.message || "Nobody similar to you is online right now.");
            } else if (response.match_found || response.room_name) {
                window.location.href = `/chat/room?id=${response.room_name}&mode=${response.mode || modePref}`;
            } else if (response.message) {
                showNotification(response.message);
            }
        } catch (error) {
            console.error(error);
        } finally {
            // Always release the button (before, some branches left it locked until reload)
            setIsMatching(false);
            matchLockRef.current = false;
        }
    };

    const startOmegleMatch = async () => {
        const now = Date.now();
        if (now - lastClickTimeRef.current < 1500) {
            showNotification("Please wait a moment before trying again.");
            return;
        }
        lastClickTimeRef.current = now;
        if (isMatching || matchLockRef.current) return;
        matchLockRef.current = true;
        setIsMatching(true);
        const activeMode = isOffline ? 'chat' : modePref;
        const intentText = `Random Opposite Gender ${activeMode}`;
        try {
            const response = await fetchApi('/matchmaking/join/', {
                method: 'POST',
                body: JSON.stringify({
                    intent: intentText,
                    username: getUsername(),
                    is_offline: isOffline,
                    mode: activeMode,
                    language_filter: languageFilter,
                    gender_filter: genderFilter
                })
            });
            refreshProfile();
            if (response.status === 'offline_activated') {
                setIsMatching(false);
                setIsOffline(false);
                showNotification(response.message);
            } else if (response.status === 'quota_exceeded') {
                setIsMatching(false);
                showNotification("Free limit reached! Consider subscribing or upgrading your plan.");
                stopPolling();
            } else if (response.match_found || response.room_name || response.status === 'match_found') {
                setIsMatching(false);
                matchLockRef.current = false;
                window.location.href = `/chat/room?id=${response.room_name}&mode=${response.mode || activeMode}`;
            } else {
                setSearchingIntent(intentText);
                pollForMatch(intentText);
            }
        } catch (error) {
            console.error(error);
            setIsMatching(false);
            matchLockRef.current = false;
        }
    };

    const startMatching = async (overrideIntent?: string, forceOffline: boolean = false, isRetry: boolean = false) => {
        const now = Date.now();
        if (!isRetry && now - lastClickTimeRef.current < 1500) {
            showNotification("Please wait a moment before trying again.");
            return;
        }
        lastClickTimeRef.current = now;
        if (isMatching || matchLockRef.current) return;
        matchLockRef.current = true;
        const intentText = overrideIntent || intent;
        if (!intentText.trim()) {
            matchLockRef.current = false;
            return;
        }
        setIsMatching(true);
        try {
            const response = await fetchApi('/matchmaking/join/', {
                method: 'POST',
                body: JSON.stringify({
                    intent: intentText,
                    username: getUsername(),
                    is_offline: forceOffline || isOffline,
                    mode: (forceOffline || isOffline) ? 'chat' : modePref,
                    language_filter: languageFilter,
                    gender_filter: genderFilter,
                    use_onboarding_data: true,
                    is_polling: isRetry
                })
            });
            refreshProfile();
            if (response.status === 'no_online_users') {
                setIsMatching(false);
                matchLockRef.current = false;
                setPendingIntent(intentText);
                setOfferOfflinePrompt(true);
            } else if (response.status === 'offline_activated') {
                setIsMatching(false);
                matchLockRef.current = false;
                setIsOffline(false);
                showNotification(response.message);
            } else if (response.status === 'quota_exceeded') {
                setIsMatching(false);
                matchLockRef.current = false;
                showNotification("Free limit reached! Consider subscribing or upgrading your plan.");
            } else if (response.match_found || response.room_name) {
                setIsMatching(false);
                matchLockRef.current = false;
                window.location.href = `/chat/room?id=${response.room_name}&mode=${response.mode || modePref}`;
            } else if (response.status === 'discovery_results') {
                setIsMatching(false);
                matchLockRef.current = false;
                if (response.message) sessionStorage.setItem('glysmork_discovery_notice', response.message);
                sessionStorage.setItem('glysmork_discovery_results', JSON.stringify(response.results));
                sessionStorage.setItem('glysmork_searching_intent', intentText);
                window.location.href = '/discovery';
            } else if (response.status === 'no_results') {
                setIsMatching(false);
                matchLockRef.current = false;
                showNotification(response.message);
            } else {
                setSearchingIntent(intentText);
                pollForMatch(intentText);
            }
        } catch (error) {
            console.error(error);
            setIsMatching(false);
            matchLockRef.current = false;
        }
    };



    return (
        <main className="min-h-screen relative bg-[#f6f7f5] text-slate-900 selection:bg-sky-500/20 font-sans">

            {/* Offline Fallback Prompt */}
            <AnimatePresence>
                {offerOfflinePrompt && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm px-4"
                    >
                        <motion.div
                            initial={{ scale: 0.95, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.95, opacity: 0 }}
                            className="bg-white rounded-3xl p-8 max-w-sm w-full shadow-2xl relative overflow-hidden"
                        >
                            <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-sky-400 to-indigo-500" />
                            <h3 className="text-xl font-bold text-slate-900 mb-2">Nobody's Online</h3>
                            <p className="text-sm text-slate-500 mb-6 leading-relaxed">
                                There are no potential matches online right now. Would you like to activate <span className="font-semibold text-slate-700">Offline Search</span> so we can notify you later when someone is found?
                            </p>
                            <div className="flex gap-3">
                                <button
                                    onClick={() => setOfferOfflinePrompt(false)}
                                    className="flex-1 py-3 px-4 rounded-xl font-semibold text-sm text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={() => {
                                        setOfferOfflinePrompt(false);
                                        if (pendingIntent === 'Persona Match') {
                                            startPersonaMatch(true, true);
                                        } else {
                                            startMatching(pendingIntent || undefined, true, true);
                                        }
                                    }}
                                    className="flex-1 py-3 px-4 rounded-xl font-bold text-sm text-white bg-slate-900 hover:bg-slate-800 shadow-sm hover:shadow transition-all"
                                >
                                    Search Offline
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Exit Notification Toast */}
            <AnimatePresence>
                {exitNotification && (
                    <motion.div
                        initial={{ y: -50, opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        exit={{ y: -50, opacity: 0 }}
                        className="fixed top-24 left-1/2 -translate-x-1/2 z-[60] bg-slate-900 text-white px-6 py-3 rounded-full font-semibold text-sm shadow-lg flex items-center gap-3"
                    >
                        <AlertTriangle className="w-4 h-4" />
                        {exitNotification}
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Chat Notification Toasts */}
            <div className="fixed top-28 right-4 sm:right-6 z-[60] flex flex-col gap-3 max-w-[calc(100vw-2rem)] w-80">
                <AnimatePresence>
                    {chatNotifs.map((notif) => (
                        <motion.div
                            key={notif.id}
                            initial={{ x: 120, opacity: 0 }}
                            animate={{ x: 0, opacity: 1 }}
                            exit={{ x: 120, opacity: 0 }}
                            transition={{ type: 'spring', damping: 20 }}
                            className="bg-white border border-slate-200/50 rounded-2xl px-4 py-4 shadow-lg"
                        >
                            <div className="flex items-center gap-3 mb-3">
                                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-sky-400 to-sky-500 flex items-center justify-center font-bold text-white text-sm flex-shrink-0">
                                    {notif.sender.charAt(0).toUpperCase()}
                                </div>
                                <div className="flex-1 min-w-0">
                                    <p className="text-slate-900 text-sm font-semibold truncate">{notif.sender}</p>
                                    <p className="text-slate-800 text-xs">wants to connect with you</p>
                                </div>
                            </div>
                            <div className="flex gap-2">
                                <Link
                                    href={`/messages/${notif.sender}`}
                                    className="flex-1 py-2 flex items-center justify-center gap-2 bg-slate-900 text-white font-semibold text-xs rounded-full hover:bg-slate-800 transition-colors"
                                >
                                    <MessageSquare className="w-3.5 h-3.5" /> Reply
                                </Link>
                                {!notif.isFriend && !notif.isPending && (
                                    <button
                                        onClick={async () => {
                                            try {
                                                await fetchApi('/matchmaking/friends/', {
                                                    method: 'POST',
                                                    body: JSON.stringify({
                                                        username: getUsername(),
                                                        target_username: notif.sender,
                                                        action: notif.isReceivedRequest ? 'accept' : 'request',
                                                    }),
                                                });
                                                await fetchApi('/matchmaking/notifications/', {
                                                    method: 'POST',
                                                    headers: { 'Content-Type': 'application/json' },
                                                    body: JSON.stringify({ ids: [notif.id] }),
                                                });
                                                setChatNotifs(prev => prev.filter(n => n.id !== notif.id));
                                            } catch { }
                                        }}
                                        className={`flex-1 py-2 flex items-center justify-center gap-2 font-semibold text-xs rounded-full transition-colors ${
                                            notif.isReceivedRequest 
                                            ? 'bg-green-100 border-green-200 text-green-700 hover:bg-green-200 border' 
                                            : 'bg-white/50 border-slate-200/50 text-slate-800 hover:bg-white/60 border'
                                        }`}
                                    >
                                        <Zap className="w-3.5 h-3.5" /> {notif.isReceivedRequest ? 'Accept' : 'Add Friend'}
                                    </button>
                                )}
                            </div>
                        </motion.div>
                    ))}
                </AnimatePresence>
            </div>

            {/* Scanning Network Overlay */}
            {searchingIntent && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-white/95 backdrop-blur-sm"
                >
                    <div className="relative flex items-center justify-center mb-10">
                        {[0, 1, 2].map(i => (
                            <motion.div
                                key={i}
                                className="absolute rounded-full border border-slate-400/50/30"
                                animate={{ scale: [1, 2.5], opacity: [0.6, 0] }}
                                transition={{ duration: 2, delay: i * 0.6, repeat: Infinity, ease: 'easeOut' }}
                                style={{ width: 80, height: 80 }}
                            />
                        ))}
                        <div className="w-20 h-20 rounded-full border-2 border-t-sky-400 border-r-sky-300 border-b-sky-400 border-l-transparent animate-spin" />
                        <Zap className="absolute w-6 h-6 text-sky-400 animate-pulse" />
                    </div>
                    <h2 className="text-2xl font-bold tracking-wide text-slate-800 mb-3">Finding your match...</h2>
                    <p className="text-sm text-slate-500 mb-2 border-l-2 border-slate-300/50 pl-4 max-w-xs text-center">
                        {searchingIntent === 'Random Connection'
                            ? 'Waiting for someone special...'
                            : <>Looking for: <span className="text-slate-800 font-semibold">&quot;{searchingIntent}&quot;</span></>
                        }
                    </p>
                    <p className="text-xs text-slate-400 mb-10">Retrying every 3 seconds automatically</p>
                    <button
                        onClick={stopPolling}
                        className="px-8 py-3 border border-slate-300/50 text-slate-800 text-sm font-semibold hover:bg-white/50 transition-colors rounded-full"
                    >
                        Cancel Search
                    </button>
                </motion.div>
            )}



            {/* Shared Header */}
            <Header />

            {/* Main Content — search first, everything else below it */}
            <div className="relative z-10 w-full max-w-5xl mx-auto px-4 sm:px-6 pt-24 sm:pt-28 pb-16">

                {/* Greeting */}
                <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-6">
                    <div>
                        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
                            {username ? <>Hi, {username}</> : 'Welcome'}
                        </h1>
                        <p className="text-slate-500 mt-1">Describe who you want to meet, and Glysmork finds people who match.</p>
                    </div>
                    <div className="flex items-center gap-2 text-sm text-slate-600 bg-white border border-slate-200 rounded-full px-3 py-1.5 self-start sm:self-auto">
                        <span className="w-2 h-2 rounded-full bg-green-500" />
                        <span><b className="text-slate-900">{onlineCount}</b> online</span>
                        <span className="text-slate-300">·</span>
                        <span>{totalUsers} members</span>
                    </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">

                    {/* Left: the three ways to find people */}
                    <div className="lg:col-span-2 flex flex-col gap-5">

                        {/* Smart Search */}
                        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-sm">
                            <div className="flex items-center gap-2 mb-3">
                                <Zap className="w-4 h-4 text-sky-500" />
                                <h2 className="font-semibold text-slate-900">Smart Search</h2>
                            </div>
                            <div className="flex flex-col sm:flex-row gap-2">
                                <input
                                    type="text"
                                    value={intent}
                                    onChange={(e) => setIntent(e.target.value)}
                                    onKeyDown={(e) => e.key === 'Enter' && startMatching()}
                                    placeholder="e.g. Python developer who loves chess"
                                    aria-label="Who do you want to meet?"
                                    className="flex-1 min-w-0 px-4 py-3 bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 focus:outline-none focus:bg-white focus:border-slate-400 rounded-xl transition-colors"
                                />
                                <button
                                    onClick={() => startMatching()}
                                    disabled={!intent.trim() || isMatching}
                                    className="px-6 py-3 bg-slate-900 text-white font-semibold rounded-xl flex items-center justify-center gap-2 hover:bg-slate-800 active:scale-[0.98] transition disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                    {isMatching ? 'Searching…' : <>Search <ArrowUpRight className="w-4 h-4" /></>}
                                </button>
                            </div>

                            {/* Example searches */}
                            {!intent && (
                                <div className="flex flex-wrap gap-2 mt-3">
                                    {['Co-founder for a fintech idea', 'Designer to build an app with', 'Someone into trekking'].map(ex => (
                                        <button key={ex} onClick={() => setIntent(ex)}
                                            className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-full px-3 py-1 hover:border-slate-400 transition-colors">
                                            {ex}
                                        </button>
                                    ))}
                                </div>
                            )}

                            {/* Options */}
                            <div className="flex flex-wrap items-center gap-2 mt-4 pt-4 border-t border-slate-100">
                                <div className="inline-flex p-0.5 bg-slate-100 rounded-lg text-xs font-medium" role="group" aria-label="Who to search">
                                    <button onClick={() => setIsOffline(false)} className={`px-3 py-1.5 rounded-md transition ${!isOffline ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>Online now</button>
                                    <button onClick={() => setIsOffline(true)} className={`px-3 py-1.5 rounded-md transition flex items-center gap-1 ${isOffline ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}><Clock className="w-3 h-3" />Everyone</button>
                                </div>
                                <div className="inline-flex p-0.5 bg-slate-100 rounded-lg text-xs font-medium" role="group" aria-label="How to connect">
                                    <button onClick={() => setModePref('chat')} className={`px-3 py-1.5 rounded-md transition flex items-center gap-1 ${modePref === 'chat' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}><MessageSquare className="w-3 h-3" />Chat</button>
                                    <button onClick={() => setModePref('video')} className={`px-3 py-1.5 rounded-md transition flex items-center gap-1 ${modePref === 'video' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}><Video className="w-3 h-3" />Video</button>
                                </div>
                                <button
                                    onClick={() => setShowFilters(!showFilters)}
                                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition ${showFilters ? 'border-slate-400 text-slate-900' : 'border-slate-200 text-slate-500 hover:text-slate-900'}`}
                                >
                                    <Users className="w-3 h-3" />
                                    Filters
                                    {(languageFilter.length > 0 || genderFilter !== 'A') && (
                                        <span className="w-4 h-4 rounded-full bg-slate-900 text-white text-[9px] font-bold flex items-center justify-center">
                                            {[languageFilter.length > 0, genderFilter !== 'A'].filter(Boolean).length}
                                        </span>
                                    )}
                                </button>
                            </div>
                            <p className="text-xs text-slate-400 mt-2">
                                {isOffline
                                    ? 'Searching everyone, including people who are offline. They’ll see your request when they’re back.'
                                    : 'Searching people who are online right now.'}
                            </p>

                            {showFilters && (
                                <div className="mt-4 p-4 bg-slate-50 border border-slate-200 rounded-xl flex flex-col gap-4">
                                    <div>
                                        <div className="text-xs font-medium text-slate-500 mb-2">Speaks</div>
                                        <div className="flex flex-wrap gap-1.5">
                                            {[
                                                { id: 'en', label: 'English' }, { id: 'hi', label: 'Hindi' }, { id: 'es', label: 'Spanish' },
                                                { id: 'zh', label: 'Chinese' }, { id: 'fr', label: 'French' }, { id: 'de', label: 'German' },
                                                { id: 'pt', label: 'Portuguese' }, { id: 'ja', label: 'Japanese' }, { id: 'ru', label: 'Russian' }
                                            ].map(l => (
                                                <button
                                                    key={l.id}
                                                    onClick={() => setLanguageFilter(prev => prev.includes(l.id) ? prev.filter(x => x !== l.id) : [...prev, l.id])}
                                                    className={`px-3 py-1 rounded-full text-xs border transition ${languageFilter.includes(l.id) ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200 text-slate-600 hover:border-slate-400'}`}
                                                >
                                                    {l.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    <div>
                                        <div className="text-xs font-medium text-slate-500 mb-2">Gender</div>
                                        <div className="flex flex-wrap gap-1.5">
                                            {[{ id: 'A', label: 'Anyone' }, { id: 'M', label: 'Male' }, { id: 'F', label: 'Female' }].map(g => (
                                                <button
                                                    key={g.id}
                                                    onClick={() => setGenderFilter(g.id)}
                                                    className={`px-3 py-1 rounded-full text-xs border transition ${genderFilter === g.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200 text-slate-600 hover:border-slate-400'}`}
                                                >
                                                    {g.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    <div className="flex items-center justify-between gap-3">
                                        <p className="text-[11px] text-slate-400">Filters use what people set on their profile, so people who left it blank won&apos;t show up.</p>
                                        <button onClick={() => { setLanguageFilter([]); setGenderFilter('A'); }} className="text-xs font-medium text-slate-500 hover:text-slate-900 shrink-0">Clear</button>
                                    </div>
                                </div>
                            )}
                        </section>

                        {/* Persona Match + Roulette */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                            <button
                                onClick={() => startPersonaMatch()}
                                disabled={isMatching}
                                className="text-left flex flex-col justify-start bg-white border border-slate-200 rounded-2xl p-5 shadow-sm hover:border-slate-400 active:scale-[0.99] transition disabled:opacity-40 group"
                            >
                                <div className="w-full flex items-center justify-between mb-2">
                                    <div className="flex items-center gap-2">
                                        <User className="w-4 h-4 text-violet-500" />
                                        <h2 className="font-semibold text-slate-900">Match by my profile</h2>
                                    </div>
                                    <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-slate-900 transition-colors" />
                                </div>
                                <p className="text-sm text-slate-500">People who share your interests and skills. No typing needed.</p>
                            </button>

                            <button
                                onClick={() => startOmegleMatch()}
                                disabled={isMatching || isOffline}
                                title={isOffline ? 'Random match only works with people online now' : undefined}
                                className="text-left flex flex-col justify-start bg-white border border-slate-200 rounded-2xl p-5 shadow-sm hover:border-slate-400 active:scale-[0.99] transition disabled:opacity-40 disabled:cursor-not-allowed group"
                            >
                                <div className="w-full flex items-center justify-between mb-2">
                                    <div className="flex items-center gap-2">
                                        <Shuffle className="w-4 h-4 text-green-500" />
                                        <h2 className="font-semibold text-slate-900">Random match</h2>
                                    </div>
                                    <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-slate-900 transition-colors" />
                                </div>
                                <p className="text-sm text-slate-500">
                                    {isOffline ? 'Switch to “Online now” to use this.' : 'Meet someone new who is online right now.'}
                                </p>
                            </button>
                        </div>
                    </div>

                    {/* Right: usage + visibility */}
                    <aside className="flex flex-col gap-5">
                        <section className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                            <div className="flex items-center justify-between mb-4">
                                <h2 className="font-semibold text-slate-900">Left today</h2>
                                {getQuota(profile)?.is_premium ? (
                                    <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-800 text-[11px] font-semibold px-2 py-0.5 rounded-full">
                                        <Zap className="w-3 h-3" /> Pro
                                        {profile?.subscription_expiry && (() => {
                                            const diff = new Date(profile.subscription_expiry).getTime() - Date.now();
                                            if (diff < 0) return ' · expired';
                                            const hours = Math.ceil(diff / 3600000);
                                            return hours < 24 ? ` · ${hours}h left` : ` · ${Math.ceil(diff / 86400000)}d left`;
                                        })()}
                                    </span>
                                ) : (
                                    <Link href="/pricing" className="text-xs font-medium text-sky-600 hover:text-sky-700">Get more</Link>
                                )}
                            </div>
                            <div className="flex flex-col gap-3">
                                {profile ? <QuotaBars profile={profile} compact /> : (
                                    <div className="space-y-3" aria-hidden>
                                        {[0, 1, 2].map(i => <div key={i} className="h-6 bg-slate-100 rounded animate-pulse" />)}
                                    </div>
                                )}
                            </div>
                        </section>

                        <section className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                            <label className="flex items-start justify-between gap-4 cursor-pointer">
                                <span>
                                    <span className="block font-semibold text-slate-900 text-sm">Show me when I’m offline</span>
                                    <span className="block text-xs text-slate-500 mt-1">People can find you and send a request or message while you’re away.</span>
                                </span>
                                <span className="relative flex-shrink-0 mt-0.5">
                                    <input
                                        type="checkbox"
                                        className="sr-only"
                                        checked={!!profile?.available_for_offline_search}
                                        onChange={handleToggleOfflineSearch}
                                    />
                                    <span className={`block w-10 h-6 rounded-full transition-colors ${profile?.available_for_offline_search ? 'bg-sky-500' : 'bg-slate-200'}`} />
                                    <span className={`absolute left-1 top-1 bg-white w-4 h-4 rounded-full transition-transform shadow-sm ${profile?.available_for_offline_search ? 'translate-x-4' : ''}`} />
                                </span>
                            </label>
                        </section>
                    </aside>
                </div>
            </div>
        </main>
    );
}
