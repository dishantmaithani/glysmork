"use client";

import { useState, useEffect } from 'react';
import { fetchApi } from '@/lib/api';
import Header from '@/components/Header';
import Avatar from '@/components/Avatar';
import { MessageSquare, ArrowRight, X } from 'lucide-react';
import { useNotification } from '@/components/NotificationProvider';
import Link from 'next/link';
import { useRouter } from 'next/navigation';


export default function InboxPage() {
    const [loading, setLoading] = useState(true);
    const [username, setUsername] = useState<string | null>(null);
    const [ringingUsername, setRingingUsername] = useState<string | null>(null);
    const { sendSignal } = useNotification();
    const router = useRouter();
    const [friendsData, setFriendsData] = useState<{
        friends: { id: number, username: string, is_online?: boolean, profile_image?: string | null }[],
        received: { id: number, username: string, profile_image?: string | null }[],
        sent: { id: number, username: string }[]
    }>({ friends: [], received: [], sent: [] });
    const [chatNotifs, setChatNotifs] = useState<{ id: number; sender: string; sender_profile_image?: string | null; message: string; room_name: string }[]>([]);



    useEffect(() => {
        const u = localStorage.getItem('user');
        if (!u) {
            window.location.replace('/login');
            return;
        }
        try {
            const data = JSON.parse(u);
            setUsername(data.username);
            fetchFriends(data.username);
            fetchNotifs(data.username);
            setLoading(false);
        } catch (e) {
            window.location.replace('/login');
        }


        
        const handleNewNotif = () => {
            const stored = localStorage.getItem('user');
            if (stored) {
                try {
                    const u = JSON.parse(stored);
                    if (u.username) fetchNotifs(u.username);
                } catch {}
            }
        };
        window.addEventListener('sys_friend_message', handleNewNotif);

        return () => {

            window.removeEventListener('sys_friend_message', handleNewNotif);
        };
    }, []);


    const fetchFriends = async (currUser: string) => {
        try {
            const res = await fetchApi(`/matchmaking/friends/?username=${encodeURIComponent(currUser)}`);
            setFriendsData(res);
        } catch (e) {
            console.error("Failed to fetch friends", e);
        }
    };

    const fetchNotifs = async (currUser: string) => {
        try {
            const res = await fetchApi(`/matchmaking/notifications/?username=${encodeURIComponent(currUser)}`);
            if (res.notifications) setChatNotifs(res.notifications);
        } catch (e) {
            console.error("Failed to fetch notifications", e);
        }
    };

    const handleFriendAction = async (target: string, action: string) => {
        if (!username) return;
        try {
            await fetchApi('/matchmaking/friends/', {
                method: 'POST',
                body: JSON.stringify({
                    username: username,
                    target_username: target,
                    action: action
                })
            });
            fetchFriends(username);
            // the server clears the request's notification once it is answered
            fetchNotifs(username);
        } catch (e) { console.error(e); }
    };

    // A pending request shows under "Requests for you"; don't list it a second time as a message.
    const requestSenders = new Set((friendsData.received || []).map(r => r.username));
    const messageNotifs = chatNotifs.filter(n => !requestSenders.has(n.sender));
    const hasNew = messageNotifs.length > 0 || requestSenders.size > 0;
    // "kabir sent you a message!" -> "Sent you a message"
    const describe = (n: { sender: string; message: string }) => {
        if (n.message.includes('missed')) return 'You missed their call';
        const text = n.message.replace(n.sender, '').replace(/!+$/, '').trim();
        return text ? text.charAt(0).toUpperCase() + text.slice(1) : 'Sent you a message';
    };

    return (
        <main className="min-h-screen bg-glysmork text-slate-900 selection:bg-teal-600/20">

            <Header />

            <div className="relative z-10 w-full max-w-4xl mx-auto pt-24 pb-20 px-4 sm:px-6">
                <header className="mb-8 rise">
                    <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">Messages</h1>
                    <p className="text-slate-600 mt-1">New messages, requests, and the people you can chat with.</p>
                </header>

                {loading ? (
                    <div className="flex justify-center py-20">
                        <div className="w-8 h-8 border-2 border-sand-300 border-t-teal-700 rounded-full animate-spin" aria-label="Loading your messages" />
                    </div>
                ) : (
                    <div className="space-y-10">
                        {/* Unread Messages (Notifications) */}
                        {messageNotifs.length > 0 && (
                            <section className="fade-up">
                                <h2 className="text-sm font-semibold text-slate-700 mb-3 flex items-center gap-2">
                                    New for you
                                    <span className="min-w-5 h-5 px-1.5 rounded-full bg-coral-700 text-white text-[11px] font-bold flex items-center justify-center">{messageNotifs.length}</span>
                                </h2>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    {messageNotifs.map(n => (
                                        <div key={n.id} className="p-4 bg-mint-100 border border-mint-200 rounded-2xl flex items-center justify-between gap-3">
                                            <div className="flex items-center gap-3 min-w-0">
                                                <Avatar name={n.sender} image={n.sender_profile_image} className="w-11 h-11 text-base" />
                                                <div className="min-w-0">
                                                    <span className="block font-semibold text-slate-900 truncate">{n.sender}</span>
                                                    <p className="text-xs text-teal-800 truncate">{describe(n)}</p>
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-1 shrink-0">
                                                <Link
                                                    href={`/messages/${n.sender}`}
                                                    className="px-4 py-2 bg-teal-700 text-white text-sm font-semibold rounded-full hover:bg-teal-800 transition-colors"
                                                    onClick={async () => {
                                                        await fetchApi('/matchmaking/notifications/', {
                                                            method: 'POST', body: JSON.stringify({ ids: [n.id] })
                                                        });
                                                    }}
                                                >
                                                    Open
                                                </Link>
                                                <button
                                                    onClick={async () => {
                                                        await fetchApi('/matchmaking/notifications/', {
                                                            method: 'POST', body: JSON.stringify({ ids: [n.id] })
                                                        });
                                                        setChatNotifs(prev => prev.filter(x => x.id !== n.id));
                                                    }}
                                                    className="w-9 h-9 flex items-center justify-center rounded-full text-teal-800 hover:bg-white transition-colors"
                                                    title="Dismiss"
                                                    aria-label={`Dismiss the notification from ${n.sender}`}
                                                >
                                                    <X className="w-4 h-4" />
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </section>
                        )}

                        {/* Friend Requests Section */}
                        {friendsData.received && friendsData.received.length > 0 && (
                            <section className="fade-up">
                                <h2 className="text-sm font-semibold text-slate-700 mb-3 flex items-center gap-2">
                                    Requests for you
                                    <span className="min-w-5 h-5 px-1.5 rounded-full bg-coral-700 text-white text-[11px] font-bold flex items-center justify-center">{friendsData.received.length}</span>
                                </h2>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    {friendsData.received.map(req => (
                                        <div key={req.id} className="p-4 bg-peach-100 border border-peach-200 rounded-2xl flex flex-wrap items-center justify-between gap-3">
                                            <Link href={`/profile/${encodeURIComponent(req.username)}`} className="flex items-center gap-3 min-w-0 hover:opacity-80 transition-opacity">
                                                <Avatar name={req.username} image={req.profile_image} className="w-11 h-11 text-base" />
                                                <span className="min-w-0">
                                                    <span className="block font-semibold text-slate-900 truncate">{req.username}</span>
                                                    <span className="block text-xs text-coral-900">wants to connect</span>
                                                </span>
                                            </Link>
                                            <div className="flex gap-2 shrink-0">
                                                <button
                                                    onClick={() => handleFriendAction(req.username, 'accept')}
                                                    className="px-4 py-2 bg-coral-700 text-white text-sm font-semibold rounded-full hover:bg-coral-800 transition-colors"
                                                >
                                                    Accept
                                                </button>
                                                {/* The server calls this action "decline"; the old "reject" was ignored, so the button did nothing. */}
                                                <button
                                                    onClick={() => handleFriendAction(req.username, 'decline')}
                                                    className="px-4 py-2 bg-white border border-peach-300 text-slate-700 text-sm font-medium rounded-full hover:border-coral-700 transition-colors"
                                                >
                                                    Decline
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </section>
                        )}

                        {/* People you can message */}
                        <section className="fade-up fade-up-1">
                            <h2 className="text-sm font-semibold text-slate-700 mb-3">Your chats</h2>
                            {friendsData.friends.length === 0 ? (
                                <div className="bg-white border border-dashed border-sand-300 rounded-3xl px-6 py-12 text-center">
                                    <div className="w-14 h-14 rounded-2xl bg-mint-200 text-teal-800 flex items-center justify-center mx-auto mb-4">
                                        <MessageSquare className="w-6 h-6" />
                                    </div>
                                    <h3 className="font-semibold text-slate-900 text-lg">{hasNew ? 'No chats yet' : 'Start your first chat'}</h3>
                                    <p className="text-sm text-slate-600 mt-1 max-w-sm mx-auto">Find someone on Search and connect with them. Your chats will show up here.</p>
                                    <Link href="/dashboard" className="inline-flex items-center gap-2 mt-5 px-5 py-2.5 bg-coral-700 text-white text-sm font-semibold rounded-full hover:bg-coral-800 transition-colors">
                                        Find people <ArrowRight className="w-4 h-4" />
                                    </Link>
                                </div>
                            ) : (
                                <div className="bg-white border border-sand-200 rounded-3xl divide-y divide-sand-200 overflow-hidden">
                                    {friendsData.friends.map(f => (
                                        <Link
                                            key={f.id}
                                            href={`/messages/${f.username}`}
                                            className="flex items-center gap-3 px-4 sm:px-5 py-3.5 hover:bg-mint-50 transition-colors group"
                                        >
                                            <span className="relative shrink-0">
                                                <Avatar name={f.username} image={f.profile_image} className="w-11 h-11 text-base" />
                                                {f.is_online && <span className="absolute bottom-0 right-0 w-3 h-3 bg-green-500 rounded-full border-2 border-white" />}
                                            </span>
                                            <span className="min-w-0 flex-1">
                                                <span className="block font-semibold text-slate-900 truncate">{f.username}</span>
                                                <span className={`block text-xs ${f.is_online ? 'text-green-700' : 'text-slate-500'}`}>{f.is_online ? 'Online now' : 'Offline'}</span>
                                            </span>
                                            <span className="text-sm font-medium text-teal-700 flex items-center gap-1 shrink-0">
                                                Chat <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                                            </span>
                                        </Link>
                                    ))}
                                </div>
                            )}
                        </section>

                    </div>
                )}
            </div>
        </main>
    );
}
