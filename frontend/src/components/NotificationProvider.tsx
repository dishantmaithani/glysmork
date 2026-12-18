"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, MessageSquare } from 'lucide-react';
import { fetchApi, getWsBase } from '@/lib/api';

// Notifications already toasted in this browser tab (survives full-page navigations,
// which this app does a lot — before, every page load re-toasted every unread notification).
const SEEN_KEY = 'glysmork_seen_notifs';
const loadSeen = (): Set<string> => {
    try { return new Set(JSON.parse(sessionStorage.getItem(SEEN_KEY) || '[]')); } catch { return new Set(); }
};
const saveSeen = (s: Set<string>) => {
    try { sessionStorage.setItem(SEEN_KEY, JSON.stringify(Array.from(s).slice(-200))); } catch { }
};

interface NotificationContextProps {
    sendSignal: (type: string, payload: any) => void;
    onlineStatus: boolean;
}

const NotificationContext = createContext<NotificationContextProps>({
    sendSignal: () => {},
    onlineStatus: false,
});

export const useNotification = () => useContext(NotificationContext);

export default function NotificationProvider({ children }: { children: React.ReactNode }) {
    const wsRef = useRef<WebSocket | null>(null);
    const [isOnline, setIsOnline] = useState(false);
    const [notifications, setNotifications] = useState<any[]>([]);
    const pingIntervalRef = useRef<NodeJS.Timeout | null>(null);
    // Call signals sent while the socket is reconnecting. Before, they were dropped, so a
    // brief network blip in the middle of call setup left the call hanging halfway.
    const pendingSignals = useRef<{ data: any; at: number }[]>([]);

    // Tracks current pathname without stale closures
    const pathnameRef = useRef<string>(typeof window !== 'undefined' ? window.location.pathname : '/');

    // Sync path and clear active toast when user navigates to sender's direct chat
    useEffect(() => {
        const syncPath = () => {
            pathnameRef.current = window.location.pathname;
            const match = window.location.pathname.match(/\/messages\/([^\/]+)/);
            if (match && match[1]) {
                const targetSender = decodeURIComponent(match[1]);
                setNotifications(prev => prev.filter(n => n.sender !== targetSender));
            }
        };
        window.addEventListener('popstate', syncPath);
        window.addEventListener('next-route-change', syncPath);
        return () => {
            window.removeEventListener('popstate', syncPath);
            window.removeEventListener('next-route-change', syncPath);
        };
    }, []);

    // Consolidated Toast: Groups notifications by sender so screen is never flooded
    const showToast = (sender: string, text: string, type: string = 'Message') => {
        if (!sender || sender === 'system' || text === 'clear_notification') return;
        
        // Suppress toast if user is already actively chatting with this sender
        if (pathnameRef.current.includes(`/messages/${sender}`)) return;

        try {
            const audio = new Audio('https://assets.mixkit.co/active_storage/sfx/2358/2358-preview.mp3');
            audio.volume = 0.4;
            audio.play().catch(() => {});
        } catch {}

        setNotifications(prev => {
            const existingIndex = prev.findIndex(n => n.sender === sender);
            if (existingIndex !== -1) {
                // Sender already has an active toast! Update in place instead of spawning extra cards
                const updated = [...prev];
                const existing = updated[existingIndex];
                updated[existingIndex] = {
                    ...existing,
                    text: text,
                    count: (existing.count || 1) + 1,
                    updatedAt: Date.now()
                };
                return updated;
            } else {
                // New sender: spawn one clean consolidated toast card
                return [...prev, {
                    id: sender,
                    sender,
                    text,
                    type,
                    count: 1,
                    updatedAt: Date.now()
                }];
            }
        });
    };

    // Auto-dismiss inactive toasts after 6 seconds
    useEffect(() => {
        if (notifications.length === 0) return;
        const timer = setInterval(() => {
            const now = Date.now();
            setNotifications(prev => prev.filter(n => now - (n.updatedAt || 0) < 6000));
        }, 1000);
        return () => clearInterval(timer);
    }, [notifications.length]);

    useEffect(() => {
        const token = localStorage.getItem('access_token');
        const userStr = localStorage.getItem('user');
        if (!token || !userStr) return;

        let user: any;
        try {
            user = JSON.parse(userStr);
        } catch {
            return;
        }

        const wsBase = getWsBase();
        // Notifications already toasted (shared by the live socket and the polling fallback)
        const seen = loadSeen();
        let closedByUs = false;            // set on unmount: don't reconnect after an intentional close
        let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
        let retryDelay = 2000;             // exponential backoff, capped below

        const scheduleReconnect = () => {
            if (closedByUs) return;
            if (reconnectTimer) clearTimeout(reconnectTimer);
            reconnectTimer = setTimeout(connect, retryDelay);
            retryDelay = Math.min(retryDelay * 2, 30000);
        };

        const connect = () => {
            if (closedByUs) return;
            const currentToken = localStorage.getItem('access_token');
            if (!currentToken) {
                scheduleReconnect();
                return;
            }

            const ws = new WebSocket(`${wsBase}/ws/notifications/?token=${currentToken}`);

            ws.onopen = () => {
                retryDelay = 2000;
                setIsOnline(true);
                // Flush queued call signals (older than 20 s are stale: the call is over)
                const fresh = pendingSignals.current.filter(p => Date.now() - p.at < 20000);
                pendingSignals.current = [];
                fresh.forEach(p => ws.send(JSON.stringify(p.data)));
                if (pingIntervalRef.current) clearInterval(pingIntervalRef.current);
                pingIntervalRef.current = setInterval(() => {
                    if (ws.readyState === WebSocket.OPEN) {
                        ws.send(JSON.stringify({ type: 'ping' }));
                    }
                }, 30000);
            };

            ws.onmessage = (event) => {
                try {
                    const data = JSON.parse(event.data);
                    window.dispatchEvent(new CustomEvent('ws_debug_recv', { detail: data }));

                    if (data.type === 'incoming_call') {
                        window.dispatchEvent(new CustomEvent('sys_incoming_call', { detail: data }));
                    } else if (data.type === 'call_answered') {
                        window.dispatchEvent(new CustomEvent('sys_call_answered', { detail: data }));
                    } else if (data.type === 'ice_candidate') {
                        window.dispatchEvent(new CustomEvent('sys_ice_candidate', { detail: data }));
                    } else if (data.type === 'call_declined') {
                        window.dispatchEvent(new CustomEvent('sys_call_declined', { detail: data }));
                    } else if (data.type === 'call_ended') {
                        window.dispatchEvent(new CustomEvent('sys_call_ended', { detail: data }));
                    } else if (data.type === 'call_failed') {
                        window.dispatchEvent(new CustomEvent('sys_call_failed', { detail: data }));
                    } else if (data.type === 'call_renegotiate') {
                        window.dispatchEvent(new CustomEvent('sys_call_renegotiate', { detail: data }));
                    } else if (data.type === 'friend_message' || data.type === 'session_message') {
                        if (data.notif_key) {
                            // The poll will see this same notification — don't toast it twice
                            seen.add(data.notif_key);
                            saveSeen(seen);
                        }
                        if (data.sender && data.sender !== user.username) {
                            showToast(
                                data.sender,
                                data.text || 'sent you a message',
                                data.type === 'friend_message' ? 'Message' : 'Session'
                            );
                            window.dispatchEvent(new CustomEvent('sys_friend_message', { detail: data }));
                        }
                    }
                } catch (e) {
                    console.error("WS Parse error", e);
                }
            };

            ws.onclose = () => {
                if (wsRef.current === ws) wsRef.current = null;
                setIsOnline(false);
                if (pingIntervalRef.current) clearInterval(pingIntervalRef.current);
                scheduleReconnect();   // reads a fresh token on the next attempt
            };

            wsRef.current = ws;
        };

        connect();

        // FAILSAFE: Polling fallback for offline notifications
        const poll = async () => {
            if (!user?.username) return;
            try {
                const data = await fetchApi(`/matchmaking/notifications/`);
                const notifs = data.notifications || [];
                let changed = false;
                for (const notif of notifs) {
                    const notifSender = notif.sender || notif.from_user;
                    if (notifSender && notifSender !== user.username) {
                        const stampKey = `${notif.id}_${notif.created_at || ''}`;
                        if (!seen.has(stampKey)) {
                            seen.add(stampKey);
                            changed = true;
                            showToast(notifSender, notif.message || 'sent you a message', 'Message');
                            window.dispatchEvent(new CustomEvent('sys_friend_message', { detail: { type: 'friend_message' } }));
                        }
                    }
                }
                if (changed) saveSeen(seen);
            } catch (e) {
                // Silently fail — WS is primary
            }
        };

        // The live socket delivers notifications instantly. Polling is only a safety net:
        // every 30 s while the socket is connected, every 5 s while it is down.
        // (Before: every 4 s no matter what — the biggest source of server load per user.)
        let lastPoll = 0;
        const pollInterval = setInterval(() => {
            const socketUp = wsRef.current?.readyState === WebSocket.OPEN;
            const every = socketUp ? 30000 : 5000;
            if (Date.now() - lastPoll >= every) {
                lastPoll = Date.now();
                poll();
            }
        }, 5000);
        lastPoll = Date.now();
        poll();

        return () => {
            closedByUs = true;
            if (reconnectTimer) clearTimeout(reconnectTimer);
            if (wsRef.current) wsRef.current.close();
            if (pingIntervalRef.current) clearInterval(pingIntervalRef.current);
            clearInterval(pollInterval);
        };
    }, []);

    // Stable identity: CallProvider's timers/effects must not restart on every render.
    const sendSignal = useCallback((type: string, payload: any) => {
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            const data = { type, ...payload };
            window.dispatchEvent(new CustomEvent('ws_debug_send', { detail: data }));
            wsRef.current.send(JSON.stringify(data));
        } else {
            // Reconnecting: send it as soon as the socket is back
            pendingSignals.current.push({ data: { type, ...payload }, at: Date.now() });
            if (pendingSignals.current.length > 200) pendingSignals.current.shift();
        }
    }, []);

    const contextValue = useMemo(() => ({ sendSignal, onlineStatus: isOnline }), [sendSignal, isOnline]);

    return (
        <NotificationContext.Provider value={contextValue}>
            {children}

            {/* Global Consolidated Toasts */}
            <div className="fixed top-20 right-4 sm:right-6 z-[9999] flex flex-col gap-3 pointer-events-none">
                <AnimatePresence>
                    {notifications.slice(-3).map((notif) => (
                        <motion.div
                            key={notif.sender}
                            initial={{ opacity: 0, y: -12 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -8 }}
                            transition={{ duration: 0.18 }}
                            onClick={() => {
                                window.location.href = `/messages/${encodeURIComponent(notif.sender)}`;
                                setNotifications(prev => prev.filter(n => n.sender !== notif.sender));
                            }}
                            className="pointer-events-auto bg-white border border-sand-200 p-4 rounded-2xl shadow-[0_18px_40px_-18px_rgba(19,78,74,0.35)] flex items-start gap-3.5 w-[calc(100vw-2rem)] max-w-sm relative overflow-hidden cursor-pointer hover:border-mint-300 transition-colors group"
                        >
                            <div className="absolute top-0 left-0 w-1.5 h-full bg-coral-600" />

                            <div className="w-10 h-10 rounded-xl bg-mint-200 flex items-center justify-center text-teal-800 flex-shrink-0">
                                <MessageSquare className="w-5 h-5" />
                            </div>

                            <div className="flex-1 min-w-0 pt-0.5">
                                <div className="flex items-center gap-2 mb-0.5">
                                    <span className="text-[10px] font-bold text-teal-700 uppercase tracking-wider">
                                        {notif.type || 'Message'}
                                    </span>
                                    {notif.count > 1 && (
                                        <span className="bg-mint-100 text-teal-800 text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                                            {notif.count} new
                                        </span>
                                    )}
                                    <span className="text-[10px] text-slate-500 font-medium ml-auto">Just now</span>
                                </div>
                                <h4 className="text-slate-900 font-bold text-sm mb-0.5 truncate">{notif.sender}</h4>
                                <p className="text-slate-600 text-xs line-clamp-2 leading-snug font-medium">
                                    {notif.text}
                                </p>
                            </div>

                            <button
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setNotifications(prev => prev.filter(n => n.sender !== notif.sender));
                                }}
                                className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-all flex-shrink-0"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </motion.div>
                    ))}
                </AnimatePresence>
            </div>
        </NotificationContext.Provider>
    );
}
