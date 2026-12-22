"use client";

import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Send, Phone, PhoneOff, Video, VideoOff, CheckCheck, Trash2, UserPlus, Check, MoreHorizontal, MoreVertical, ShieldAlert, Download, Flag, Ban, X } from 'lucide-react';
import Link from 'next/link';
import Avatar from '@/components/Avatar';
import { useCall } from '@/components/CallProvider';
import CrisisBanner from '@/components/CrisisBanner';
import { fetchApi, getMediaUrl, getWsBase, API_BASE_URL } from '@/lib/api';
import { callLabel } from '@/lib/callLabel';

type DmMessage = {
    id: any;
    sender: string;
    text: string;
    timestamp: string;
    status: 'sent' | 'delivered' | 'read';
    isRead: boolean;
    deletedForEveryone: boolean;
    is_ephemeral?: boolean;
    client_id?: string;
    is_call_log?: boolean;
    call_mode?: 'audio' | 'video';
    call_status?: 'ended' | 'declined' | 'no_answer' | 'unavailable' | 'cancelled';
    call_duration?: number;
};

export default function DMPage() {
    const params = useParams();
    const router = useRouter();
    const friend = params.username as string;
    const { startCall } = useCall();

    const [myUsername, setMyUsername] = useState<string | null>(null);
    const [friendProfileImage, setFriendProfileImage] = useState<string | null>(null);
    const [messages, setMessages] = useState<DmMessage[]>([]);
    const [input, setInput] = useState('');
    const [sending, setSending] = useState(false);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [hasMore, setHasMore] = useState(false);
    const [nextCursor, setNextCursor] = useState<any>(null);
    
    const [peerTyping, setPeerTyping] = useState(false);
    const [friendStatus, setFriendStatus] = useState<'none' | 'pending' | 'accepted'>('none');
    const [isFriendOnline, setIsFriendOnline] = useState(false);
    const [contextMenu, setContextMenu] = useState<{ id: number; x: number; y: number } | null>(null);
    const [showMore, setShowMore] = useState(false);
    // Report / Block panel (IT Rules 2021: users must be able to complain about other users)
    const [safetyPanel, setSafetyPanel] = useState<null | 'report' | 'block'>(null);
    const [reportReason, setReportReason] = useState('Blackmail or threatening to share images');
    const [reportDetails, setReportDetails] = useState('');
    const [safetyBusy, setSafetyBusy] = useState(false);
    const [safetyNotice, setSafetyNotice] = useState('');
    const messageBoxRef = useRef<HTMLTextAreaElement>(null);

    const bottomRef = useRef<HTMLDivElement>(null);
    const wsRef = useRef<WebSocket | null>(null);
    const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const lastSendTimeRef = useRef(0);
    // Socket lifecycle: reconnect after network blips/deploys, but not after we close it on purpose
    const wsClosedByUsRef = useRef(false);
    const wsReconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const wsRetryDelayRef = useRef(2000);

    const roomName = myUsername
        ? (friend.startsWith('session_') ? friend : `direct_${[myUsername, friend].sort().join('_')}`)
        : null;

    // Resolve logged-in user
    useEffect(() => {
        try {
            const u = JSON.parse(localStorage.getItem('user') || '{}');
            if (!u?.username) { router.push('/login'); return; }
            setMyUsername(u.username);
        } catch { router.push('/login'); }
    }, [router]);


    // Load message history & connect WebSocket when roomName is ready
    useEffect(() => {
        if (!roomName || !myUsername) return;

        loadMessages();
        wsClosedByUsRef.current = false;
        connectWS();
        clearNotifications();

        // Always fetch friend's profile image regardless of friendship or session type
        const friendUsername = friend.startsWith('session_') ? friend.replace('session_', '') : friend;
        fetchApi(`/users/profile/${encodeURIComponent(friendUsername)}/`)
            .then(data => {
                // fast_avatar is always set: uploaded photo or instant DiceBear CDN URL
                const img = data?.fast_avatar || data?.image;
                const isDefault = !img || img.includes('default.jpg');
                if (!isDefault && img) setFriendProfileImage(img);
                else setFriendProfileImage(`https://api.dicebear.com/7.x/adventurer/png?seed=${encodeURIComponent(friendUsername)}&size=200`);
                // Set online status from API
                setIsFriendOnline(!!data?.is_online);
            })
            .catch(() => {
                setFriendProfileImage(`https://api.dicebear.com/7.x/adventurer/png?seed=${encodeURIComponent(friendUsername)}&size=200`);
            });

        // Check friendship status (for non-session rooms)
        if (!roomName.startsWith('session_')) {
            fetchApi(`/matchmaking/friends/?username=${encodeURIComponent(myUsername)}`)
                .then(data => {
                    const isFriend = data.friends?.some((f: any) => (f.username === friend || f === friend));
                    const isPending = data.sent?.some((f: any) => (f.username === friend || f === friend));
                    if (isFriend) setFriendStatus('accepted');
                    else if (isPending) setFriendStatus('pending');
                }).catch(() => { });
        } else {
            setFriendStatus('none');
        }

        // Coming back to this tab = you've now seen the messages
        const onVisible = () => { if (document.visibilityState === 'visible') sendReadReceipt(); };
        document.addEventListener('visibilitychange', onVisible);

        return () => {
            document.removeEventListener('visibilitychange', onVisible);
            wsClosedByUsRef.current = true;
            if (wsReconnectTimerRef.current) clearTimeout(wsReconnectTimerRef.current);
            wsRef.current?.close();
            if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
        };
    }, [roomName, myUsername]);

    const loadMessages = async (cursor?: any) => {
        if (loadingMore) return;
        if (!cursor) setLoading(true);
        else setLoadingMore(true);

        try {
            const data = await fetchApi(`/room/${roomName}/messages/?username=${myUsername}${cursor ? `&cursor=${cursor}` : ''}`);
            const newMsgs = (data.results || []).map((m: any) => ({
                id: m.id,
                sender: m.sender || m.sender_username,
                text: m.text,
                timestamp: m.date_iso ? new Date(m.date_iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : (m.date ? new Date(m.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : m.timestamp),
                // The API sends `status` / `isRead` (not `is_read`) — reading the wrong field
                // made every message show a single tick after a reload.
                status: (m.status === 'read' || m.isRead || m.is_read) ? 'read' : (m.status === 'delivered' ? 'delivered' : 'sent'),
                isRead: !!(m.status === 'read' || m.isRead || m.is_read),
                deletedForEveryone: !!(m.deletedForEveryone ?? m.deleted_for_everyone),
                is_ephemeral: m.is_ephemeral,
                is_call_log: m.is_call_log,
                call_mode: m.call_mode,
                call_status: m.call_status,
                call_duration: m.call_duration,
            }));

            if (cursor) {
                setMessages(prev => {
                    const existingIds = new Set(prev.map(m => m.id));
                    const uniqueNew = newMsgs.filter((m: any) => !existingIds.has(m.id));
                    return [...uniqueNew, ...prev];
                });
            } else {
                setMessages(newMsgs);
                setTimeout(() => scrollToBottom('instant'), 100);
            }
            setHasMore(data.has_more);
            setNextCursor(data.next_cursor);
            
            // If we just loaded the first batch, send a read receipt
            if (!cursor && newMsgs.length > 0) {
               sendReadReceipt();
            }
        } catch (err) {
            console.error("Load messages error:", err);
        } finally {
            setLoading(false);
            setLoadingMore(false);
        }
    };

    const handleDownloadTranscript = async () => {
        if (!roomName) return;
        try {
            // The endpoint returns plain text, so fetch it raw (fetchApi always parses JSON,
            // which made every transcript download fail).
            const token = localStorage.getItem('access_token');
            const resp = await fetch(`${API_BASE_URL}/room/${roomName}/transcript/`, {
                headers: token ? { Authorization: `Bearer ${token}` } : {},
            });
            if (!resp.ok) throw new Error(`Transcript download failed: ${resp.status}`);
            const blob = await resp.blob();
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `transcript_${roomName}.txt`;
            a.click();
            window.URL.revokeObjectURL(url);
        } catch (e) {
            console.error("Failed to download transcript", e);
        }
    };

    const clearNotifications = async () => {
        if (!myUsername || !friend) return;
        try {
            const data = await fetchApi(`/matchmaking/notifications/?username=${encodeURIComponent(myUsername)}`);
            const relevantNotifs = data.notifications?.filter((n: any) => n.sender === friend);
            if (relevantNotifs && relevantNotifs.length > 0) {
                const ids = relevantNotifs.map((n: any) => n.id);
                await fetchApi(`/matchmaking/notifications/`, {
                    method: 'POST',
                    body: JSON.stringify({ ids }),
                });
            }
        } catch (err) {
            console.error("Clear notifications error:", err);
        }
    };

    const connectWS = () => {
        if (wsClosedByUsRef.current) return;
        if (wsRef.current) {
            wsRef.current.onclose = null; // replacing it on purpose — don't trigger a reconnect
            wsRef.current.close();
        }
        const token = localStorage.getItem('access_token');

        const ws = new WebSocket(`${getWsBase()}/ws/chat/${roomName}/?token=${token}`);
        wsRef.current = ws;

        ws.onopen = () => {
            const wasReconnect = wsRetryDelayRef.current > 2000;
            wsRetryDelayRef.current = 2000;
            // Catch up on anything sent while we were disconnected
            if (wasReconnect) loadMessages();
            // Tell the sender we've seen their messages. (Before, the receipt was only sent
            // right after the history loaded — usually before this socket was open — so it
            // was silently dropped and the sender never got the double tick.)
            sendReadReceipt();
        };

        // Before: no reconnect at all, so after any network blip or server restart
        // incoming DMs silently stopped until the page was reloaded.
        ws.onclose = () => {
            if (wsClosedByUsRef.current || wsRef.current !== ws) return;
            if (wsReconnectTimerRef.current) clearTimeout(wsReconnectTimerRef.current);
            wsReconnectTimerRef.current = setTimeout(connectWS, wsRetryDelayRef.current);
            wsRetryDelayRef.current = Math.min(wsRetryDelayRef.current * 2, 30000);
        };

        ws.onmessage = (e) => {
            let data: any;
            try { data = JSON.parse(e.data); } catch { return; }
            
            if (data.type === 'chat_message') {
                const fallbackId = Date.now() + Math.random();
                const newMsg: DmMessage = {
                    id: data.id ?? fallbackId,
                    client_id: data.client_id,
                    sender: data.username || data.sender,
                    text: data.message || data.text || "",
                    timestamp: data.date_iso ? new Date(data.date_iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : (data.timestamp ?? new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })),
                    status: data.status || ((data.username || data.sender) === myUsername ? 'sent' : 'read'),
                    isRead: data.status === 'read' || (data.username || data.sender) !== myUsername,
                    deletedForEveryone: false,
                    is_call_log: data.is_call_log,
                    call_mode: data.call_mode,
                    call_status: data.call_status,
                    call_duration: data.call_duration,
                };
                setMessages(prev => {
                    // Deduplicate by DB id OR client_id
                    if (data.id && prev.some(m => m.id === data.id)) return prev;
                    if (data.client_id && prev.some(m => m.client_id === data.client_id)) {
                        // Update the existing optimistic message with the real DB ID if available
                        return prev.map(m => m.client_id === data.client_id ? { ...m, id: data.id ?? m.id } : m);
                    }
                    return [...prev, newMsg];
                });
                // Send a read receipt for the friend's message — but only for the SAVED copy
                // (it has a DB id). The instant socket copy arrives before the message is in
                // the database, so acknowledging it marked nothing as read.
                if ((data.username || data.sender) !== myUsername && data.id) {
                   sendReadReceipt();
                }
            }
            
            if (data.type === 'typing_indicator') {
                if (data.username !== myUsername) {
                    setPeerTyping(data.event === 'typing_start');
                }
            }

            if (data.type === 'read_receipt') {
                if (data.read_by !== myUsername) {
                    setMessages(prev => prev.map(m => 
                        m.sender === myUsername ? { ...m, status: 'read' } : m
                    ));
                }
            }

            if (data.type === 'message_deleted') {
                setMessages(prev => prev.map(m =>
                    m.id === data.id ? { ...m, text: 'This message was deleted.', deletedForEveryone: true } : m
                ));
            }
        };
    };

    const sendReadReceipt = () => {
        // Only count it as "read" if the conversation is actually on screen
        if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
        if (wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({
                type: 'read_receipt',
                conversation_id: roomName,
                session_id: roomName
            }));
        }
    };

    const handleTyping = (isTyping: boolean) => {
        if (wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({
                type: isTyping ? 'typing_start' : 'typing_stop',
                username: myUsername
            }));
        }
    };

    const sendMessage = async () => {
        const now = Date.now();
        if (now - lastSendTimeRef.current < 400) return;
        if (!input.trim() || sending || !roomName || !myUsername) return;
        lastSendTimeRef.current = now;
        const text = input.trim();
        setInput('');
        setSending(true);
        handleTyping(false); // Stop typing on send

        const clientId = crypto.randomUUID();

        // Optimistic UI update
        const optimisticMsg: DmMessage = {
            id: Date.now() + Math.random(), // Temp ID
            client_id: clientId,
            sender: myUsername,
            text: text,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            status: 'sent',
            isRead: false,
            deletedForEveryone: false
        };
        setMessages(prev => [...prev, optimisticMsg]);

        // Dispatch over WebSocket for instant delivery to online peer
        if (wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({
                type: 'chat_message',
                message: text,
                username: myUsername,
                client_id: clientId
            }));
        }

        try {
            const saved = await fetchApi(`/room/${roomName}/messages/`, {
                method: 'POST',
                body: JSON.stringify({ username: myUsername, text, client_id: clientId }),
            });
            // Swap the temporary id for the real one (needed for delete + read ticks),
            // without downgrading a tick that a read receipt already set.
            if (saved?.id) {
                setMessages(prev => prev.map(m => m.client_id === clientId
                    ? { ...m, id: saved.id, status: m.status === 'read' ? 'read' : (saved.status === 'read' ? 'read' : m.status) }
                    : m));
            }
        } catch { /* optimistic handling */ }
        finally { setSending(false); }
    };

    const deleteForEveryone = async (msgId: number) => {
        setContextMenu(null);
        // Optimistic messages have a temporary float id until the server confirms them
        if (!Number.isInteger(msgId)) return;
        try {
            await fetchApi(`/room/messages/${msgId}/action/`, {
                method: 'POST',
                body: JSON.stringify({ action: 'delete_for_everyone' }),
            });
            setMessages(prev => prev.map(m =>
                m.id === msgId ? { ...m, text: 'This message was deleted.', deletedForEveryone: true } : m
            ));
        } catch { }
    };

    const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
        bottomRef.current?.scrollIntoView({ behavior });
    };

    useEffect(() => {
        scrollToBottom();
    }, [messages, peerTyping]);

    const friendInitial = friend.replace('session_', '').charAt(0).toUpperCase();
    const runSafetyCheck = () => {
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({ type: 'manual_analyze_chat' }));
        }
    };

    const peerUsername = friend.replace('session_', '');

    const submitReport = async () => {
        setSafetyBusy(true);
        try {
            const reason = reportDetails.trim() ? `${reportReason}: ${reportDetails.trim()}` : reportReason;
            await fetchApi(`/users/profile/${encodeURIComponent(peerUsername)}/report/`, {
                method: 'POST',
                body: JSON.stringify({ reason }),
            });
            setSafetyPanel(null);
            setReportDetails('');
            setSafetyNotice('Thanks. Our team will review this chat. You can also block this person.');
        } catch {
            setSafetyNotice('Could not send the report. Please try again.');
        } finally {
            setSafetyBusy(false);
        }
    };

    const confirmBlock = async () => {
        setSafetyBusy(true);
        try {
            await fetchApi(`/users/profile/${encodeURIComponent(peerUsername)}/block/`, { method: 'POST', body: JSON.stringify({}) });
            router.push('/messages');
        } catch {
            setSafetyNotice('Could not block. Please try again.');
            setSafetyBusy(false);
        }
    };

    return (
        <div className="flex flex-col h-screen bg-cream text-slate-900 font-sans selection:bg-teal-600/20" onClick={() => { setContextMenu(null); setShowMore(false); }}>
            {/* ── Header ── */}
            <div className="flex items-center gap-2 sm:gap-3 px-2 sm:px-4 py-3 bg-white border-b border-sand-200 sticky top-0 z-20">
                <button onClick={() => window.history.length > 2 ? router.back() : router.push('/dashboard')} aria-label="Back" className="p-2 hover:bg-sand-100 rounded-full transition-colors shrink-0">
                    <ArrowLeft className="w-5 h-5 text-slate-600" />
                </button>
                <Link href={`/profile/${encodeURIComponent(friend.replace('session_', ''))}`} className="flex items-center gap-3 flex-1 min-w-0">
                    <span className="relative shrink-0">
                        <Avatar name={friend.replace('session_', '')} image={friendProfileImage} className="w-10 h-10 text-sm" />
                        {isFriendOnline && <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-green-500 border-2 border-white" />}
                    </span>
                    <div className="flex-1 min-w-0">
                        <h2 className="font-semibold text-[15px] text-slate-900 truncate">{friend.replace('session_', 'Guest ')}</h2>
                        <p className={`text-xs truncate ${isFriendOnline ? 'text-green-700' : 'text-slate-500'}`}>
                            {isFriendOnline ? 'Online now' : roomName?.startsWith('session_') ? 'Chat from a search' : 'Direct message'}
                        </p>
                    </div>
                </Link>
                <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                    {!roomName?.startsWith('session_') && (
                        <button
                            onClick={async () => {
                                if (friendStatus !== 'none') return;
                                try {
                                    await fetchApi(`/matchmaking/friends/`, {
                                        method: 'POST',
                                        body: JSON.stringify({ username: myUsername, target_username: friend, action: 'request' }),
                                    });
                                    setFriendStatus('pending');
                                } catch { }
                            }}
                            title={friendStatus === 'accepted' ? 'Connected' : friendStatus === 'pending' ? 'Request sent' : 'Connect'}
                            aria-label={friendStatus === 'accepted' ? 'Connected' : friendStatus === 'pending' ? 'Request sent' : 'Connect'}
                            className={`p-2 rounded-full transition-colors ${friendStatus === 'accepted' ? 'text-teal-700 bg-mint-100' : friendStatus === 'pending' ? 'text-amber-600' : 'text-slate-600 hover:bg-sand-100'}`}
                        >
                            {friendStatus === 'accepted' ? <Check className="w-5 h-5" /> : <UserPlus className="w-5 h-5" />}
                        </button>
                    )}
                    <button onClick={() => startCall(friend.replace('session_', ''), 'audio', roomName || undefined)} title="Voice call" aria-label="Voice call" className="p-2 text-teal-800 hover:bg-mint-100 rounded-full transition-colors"><Phone className="w-5 h-5" /></button>
                    <button onClick={() => startCall(friend.replace('session_', ''), 'video', roomName || undefined)} title="Video call" aria-label="Video call" className="p-2 text-teal-800 hover:bg-mint-100 rounded-full transition-colors"><Video className="w-5 h-5" /></button>

                    {/* Less-used actions: shown as icons on bigger screens, in a small menu on phones
                        (five icons in a row left no room for the person's name). */}
                    <button
                        onClick={runSafetyCheck}
                        className="hidden sm:block p-2 text-rose-500 hover:bg-rose-50 rounded-full transition-colors"
                        title="Safety check of this chat"
                        aria-label="Safety check of this chat"
                    >
                        <ShieldAlert className="w-5 h-5" />
                    </button>
                    <button
                        onClick={handleDownloadTranscript}
                        className="hidden sm:block p-2 text-slate-600 hover:text-slate-900 hover:bg-sand-100 rounded-full transition-colors"
                        title="Download this chat"
                        aria-label="Download this chat"
                    >
                        <Download className="w-5 h-5" />
                    </button>
                    <div className="relative">
                        <button
                            onClick={(e) => { e.stopPropagation(); setShowMore(v => !v); }}
                            aria-label="More actions"
                            aria-expanded={showMore}
                            className="p-2 text-slate-600 hover:bg-sand-100 rounded-full transition-colors"
                        >
                            <MoreVertical className="w-5 h-5" />
                        </button>
                        {showMore && (
                            <div className="absolute right-0 top-full mt-1 w-52 bg-white border border-sand-200 rounded-xl shadow-lg py-1 z-30">
                                <button onClick={runSafetyCheck} className="sm:hidden w-full flex items-center gap-2.5 px-3 py-2.5 text-sm text-slate-700 hover:bg-sand-100 text-left">
                                    <ShieldAlert className="w-4 h-4 text-rose-500" /> Safety check
                                </button>
                                <button onClick={handleDownloadTranscript} className="sm:hidden w-full flex items-center gap-2.5 px-3 py-2.5 text-sm text-slate-700 hover:bg-sand-100 text-left">
                                    <Download className="w-4 h-4" /> Download this chat
                                </button>
                                <button onClick={() => { setSafetyNotice(''); setSafetyPanel('report'); setShowMore(false); }} className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm text-slate-700 hover:bg-sand-100 text-left">
                                    <Flag className="w-4 h-4 text-amber-600" /> Report {peerUsername}
                                </button>
                                <button onClick={() => { setSafetyNotice(''); setSafetyPanel('block'); setShowMore(false); }} className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm text-rose-600 hover:bg-rose-50 text-left">
                                    <Ban className="w-4 h-4" /> Block {peerUsername}
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* ── Report / Block panel ── */}
            {(safetyPanel || safetyNotice) && (
                <div className="px-4 py-3 bg-white border-b border-sand-200 text-sm" onClick={(e) => e.stopPropagation()}>
                    {safetyPanel === 'report' && (
                        <div className="space-y-2 max-w-md">
                            <div className="flex items-center justify-between">
                                <p className="font-semibold text-slate-900">Report {peerUsername}</p>
                                <button onClick={() => setSafetyPanel(null)} aria-label="Close" className="p-1 rounded-full hover:bg-sand-100"><X className="w-4 h-4" /></button>
                            </div>
                            <p className="text-xs text-slate-600">Our moderators will read this chat to check what happened. {peerUsername} won&apos;t be told who reported them.</p>
                            <select value={reportReason} onChange={(e) => setReportReason(e.target.value)} className="w-full border border-sand-200 rounded-lg px-3 py-2 bg-white">
                                {['Blackmail or threatening to share images', 'Harassment or bullying', 'Sexual content or nudity', 'Scam or asking for money', 'Fake profile or impersonation', 'Seems under 18', 'Hate speech', 'Threats or violence', 'Spam or advertising', 'Something else'].map(r => <option key={r}>{r}</option>)}
                            </select>
                            <textarea value={reportDetails} onChange={(e) => setReportDetails(e.target.value)} maxLength={500} rows={2} placeholder="Anything else we should know? (optional)" className="w-full border border-sand-200 rounded-lg px-3 py-2" />
                            <button onClick={submitReport} disabled={safetyBusy} className="px-4 py-2 rounded-full bg-slate-900 text-white font-semibold disabled:opacity-60">{safetyBusy ? 'Sending…' : 'Send report'}</button>
                        </div>
                    )}
                    {safetyPanel === 'block' && (
                        <div className="space-y-2 max-w-md">
                            <p className="font-semibold text-slate-900">Block {peerUsername}?</p>
                            <p className="text-xs text-slate-600">They won&apos;t be able to message or call you, and this chat will close for both of you. They won&apos;t be told.</p>
                            <div className="flex gap-2">
                                <button onClick={confirmBlock} disabled={safetyBusy} className="px-4 py-2 rounded-full bg-rose-600 text-white font-semibold disabled:opacity-60">{safetyBusy ? 'Blocking…' : 'Block'}</button>
                                <button onClick={() => setSafetyPanel(null)} className="px-4 py-2 rounded-full border border-sand-200">Cancel</button>
                            </div>
                        </div>
                    )}
                    {!safetyPanel && safetyNotice && (
                        <div className="flex items-start justify-between gap-2">
                            <p className="text-slate-700">{safetyNotice}</p>
                            <button onClick={() => setSafetyNotice('')} aria-label="Dismiss" className="p-1 rounded-full hover:bg-sand-100"><X className="w-4 h-4" /></button>
                        </div>
                    )}
                </div>
            )}

            <CrisisBanner texts={messages.map(m => m.text)} />

            {/* ── Messages ── */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
                {hasMore && (
                    <div className="flex justify-center pb-4">
                        <button 
                            onClick={() => loadMessages(nextCursor)}
                            disabled={loadingMore}
                            className="text-xs font-medium text-slate-600 hover:text-slate-900 flex items-center gap-2 bg-white px-4 py-2 border border-sand-200 rounded-full transition-colors"
                        >
                            {loadingMore ? 'Loading…' : 'Older messages'}
                            <MoreHorizontal className="w-3 h-3" />
                        </button>
                    </div>
                )}

                {loading ? (
                    <div className="flex justify-center py-10"><div className="w-6 h-6 border-2 border-sand-300 border-t-teal-700 rounded-full animate-spin" aria-label="Loading messages" /></div>
                ) : (
                    <>
                        {/* Nothing sent yet: a friendly start instead of a blank screen */}
                        {messages.length === 0 && (
                            <div className="flex flex-col items-center text-center py-10 px-4 fade-up">
                                <Avatar name={friend.replace('session_', '')} image={friendProfileImage} className="w-16 h-16 text-xl mb-3" />
                                <p className="font-semibold text-slate-900">Say hi to {friend.replace('session_', 'Guest ')}</p>
                                <p className="text-sm text-slate-600 mt-1 max-w-xs">This is the start of your chat. A short hello is enough.</p>
                                <div className="flex flex-wrap justify-center gap-2 mt-4">
                                    {['Hi! 👋', 'What are you working on these days?', 'What brought you to Glysmork?'].map(t => (
                                        <button key={t} onClick={() => { setInput(t); messageBoxRef.current?.focus(); }}
                                            className="text-sm text-teal-800 bg-white border border-mint-300 rounded-full px-3 py-1.5 hover:bg-mint-100 transition-colors">
                                            {t}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                        {messages.map((msg, idx) => {
                            const isMe = msg.sender === myUsername;
                            const isDeleted = msg.deletedForEveryone;
                            
                            if (msg.is_call_log) {
                                const Icon = msg.call_mode === 'video' ? Video : Phone;
                                const statusColor = msg.call_status === 'ended' ? 'text-emerald-600' : 'text-rose-500';
                                const durationDisp = msg.call_duration ? `${Math.floor(msg.call_duration/60)}:${(msg.call_duration%60).toString().padStart(2, '0')}` : '';
                                
                                return (
                                    <motion.div key={msg.client_id || msg.id || idx} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex justify-center my-4">
                                        <div className="bg-white border border-slate-200/80 shadow-sm rounded-[20px] px-5 py-3 flex items-center gap-4">
                                            <div className={`p-2.5 rounded-full bg-slate-50 ${statusColor}`}>
                                                <Icon className="w-4 h-4" />
                                            </div>
                                            <div className="flex flex-col">
                                                <span className="text-[13px] font-semibold text-slate-800">
                                                    {callLabel(msg.call_mode, msg.call_status)}
                                                </span>
                                                <span className="text-[11px] font-medium text-slate-500 flex items-center gap-2 mt-0.5">
                                                    {msg.timestamp} {durationDisp && `• ${durationDisp}`}
                                                </span>
                                            </div>
                                        </div>
                                    </motion.div>
                                );
                            }

                            return (
                                <motion.div key={msg.client_id || msg.id || idx} initial={{ opacity: 0, x: isMe ? 10 : -10 }} animate={{ opacity: 1, x: 0 }} className={`flex items-end gap-2 ${isMe ? 'justify-end' : 'justify-start'}`}>
                                    {/* Avatar for incoming messages */}
                                    {!isMe && (
                                        <Avatar name={friend.replace('session_', '')} image={friendProfileImage} className="w-7 h-7 text-[10px] mb-1" />
                                    )}
                                    <div 
                                        className={`max-w-[70%] flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                                        onContextMenu={(e) => { if (isMe && !isDeleted) { e.preventDefault(); setContextMenu({ id: msg.id, x: e.clientX, y: e.clientY }); } }}
                                    >
                                        <div className={`px-4 py-2.5 text-[15px] leading-relaxed ${isDeleted ? 'bg-sand-100 text-slate-500 italic rounded-[24px]' : isMe ? 'bg-teal-700 text-white rounded-[24px] rounded-br-sm' : 'bg-white text-slate-800 border border-sand-200 rounded-[24px] rounded-bl-sm'}`}>
                                            {msg.text}
                                        </div>
                                        <div className="flex items-center gap-1.5 mt-1.5 px-2">
                                            <span className="text-[11px] text-slate-500">
                                                {msg.timestamp}
                                            </span>
                                            {isMe && !isDeleted && (
                                                msg.status === 'read' ? (
                                                    <CheckCheck className="w-[14px] h-[14px] text-teal-600" />
                                                ) : (
                                                    <Check className="w-[14px] h-[14px] text-slate-400" />
                                                )
                                            )}
                                        </div>
                                    </div>
                                </motion.div>
                            );
                        })}
                        {peerTyping && (
                            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex justify-start">
                                <div className="bg-white border border-slate-200/60 px-4 py-3 rounded-[24px] rounded-bl-sm flex gap-1.5 items-center shadow-sm">
                                    <span className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                                    <span className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                                    <span className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                                </div>
                            </motion.div>
                        )}
                    </>
                )}
                <div ref={bottomRef} className="h-4" />
            </div>

            {/* ── Input bar ── */}
            <div className="p-3 sm:p-4 bg-white border-t border-sand-200 z-20">
                <div className="flex items-end gap-2 bg-sand-100 rounded-[24px] pl-4 pr-2 py-1.5 border border-sand-200 focus-within:border-teal-600 focus-within:bg-white transition-colors">
                    <textarea
                        ref={messageBoxRef}
                        value={input}
                        onChange={e => {
                            setInput(e.target.value);
                            handleTyping(e.target.value.length > 0);
                            if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
                            typingTimeoutRef.current = setTimeout(() => handleTyping(false), 3000);
                        }}
                        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); } }}
                        placeholder="Type a message..."
                        rows={1}
                        aria-label="Type a message" className="flex-1 bg-transparent text-[15px] text-slate-900 placeholder-slate-500 p-2 focus:outline-none resize-none max-h-32"
                    />
                    <button onClick={sendMessage} disabled={!input.trim() || sending} aria-label="Send" className="p-3 mb-0.5 bg-coral-700 text-white rounded-full disabled:opacity-40 disabled:bg-slate-300 hover:bg-coral-800 transition-colors">
                        <Send className="w-4 h-4" />
                    </button>
                </div>
            </div>
            
            {/* Context Menu */}
            <AnimatePresence>
                {contextMenu && (
                    <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="fixed z-50 bg-white border border-slate-200 shadow-xl rounded-xl p-1.5" style={{ top: contextMenu.y, left: contextMenu.x - 150 }}>
                        <button onClick={() => deleteForEveryone(contextMenu.id)} className="flex items-center gap-2 px-4 py-2.5 text-[13px] font-medium text-rose-600 hover:bg-rose-50 w-full rounded-lg transition-colors"><Trash2 className="w-4 h-4" /> Delete for everyone</button>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
