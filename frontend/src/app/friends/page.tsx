"use client";

import { useState, useEffect } from 'react';
import { fetchApi } from '@/lib/api';
import Header from '@/components/Header';
import Avatar from '@/components/Avatar';
import { MessageSquare, ArrowRight, Users, Phone, Video } from 'lucide-react';
import { useNotification } from '@/components/NotificationProvider';
import { useCall } from '@/components/CallProvider';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

export default function FriendsPage() {
    const [loading, setLoading] = useState(true);
    const [username, setUsername] = useState<string | null>(null);
    const [ringingUsername, setRingingUsername] = useState<string | null>(null);
    const { sendSignal } = useNotification();
    const { startCall } = useCall();
    const router = useRouter();
    const [friendsData, setFriendsData] = useState<{
        friends: { id: number, username: string, is_online?: boolean, profile_image?: string | null }[],
        received: { id: number, username: string, profile_image?: string | null }[],
        sent: { id: number, username: string, profile_image?: string | null }[]
    }>({ friends: [], received: [], sent: [] });
    const [chatNotifs, setChatNotifs] = useState<{ id: number; sender: string; message: string; room_name: string }[]>([]);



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



        return () => {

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
        } catch (e) { console.error(e); }
    };

    return (
        <main className="min-h-screen bg-glysmork text-slate-900 selection:bg-teal-600/20">

            <Header />

            <div className="relative z-10 w-full max-w-4xl mx-auto pt-24 pb-20 px-4 sm:px-6">
                <header className="mb-8 rise">
                    <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">Connections</h1>
                    <p className="text-slate-600 mt-1">People you&apos;ve connected with. Message or call them any time.</p>
                </header>

                {loading ? (
                    <div className="flex justify-center py-20">
                        <div className="w-8 h-8 border-2 border-sand-300 border-t-teal-700 rounded-full animate-spin" aria-label="Loading your connections" />
                    </div>
                ) : (
                    <div className="space-y-10">

                        {/* Requests come first: they are waiting for an answer */}
                        {friendsData.received.length > 0 && (
                            <section className="fade-up">
                                <h2 className="text-sm font-semibold text-slate-700 mb-3 flex items-center gap-2">
                                    Requests for you
                                    <span className="min-w-5 h-5 px-1.5 rounded-full bg-coral-700 text-white text-[11px] font-bold flex items-center justify-center">{friendsData.received.length}</span>
                                </h2>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    {friendsData.received.map(f => (
                                        <div key={f.id} className="p-4 bg-peach-100 border border-peach-200 rounded-2xl flex flex-wrap items-center justify-between gap-3">
                                            <Link href={`/profile/${encodeURIComponent(f.username)}`} className="flex items-center gap-3 min-w-0 hover:opacity-80 transition-opacity">
                                                <Avatar name={f.username} image={f.profile_image} className="w-11 h-11 text-base" />
                                                <span className="min-w-0">
                                                    <span className="block font-semibold text-slate-900 truncate">{f.username}</span>
                                                    <span className="block text-xs text-coral-900">wants to connect</span>
                                                </span>
                                            </Link>
                                            <div className="flex gap-2 shrink-0">
                                                <button
                                                    onClick={() => handleFriendAction(f.username, 'accept')}
                                                    className="px-4 py-2 bg-coral-700 text-white text-sm font-semibold rounded-full hover:bg-coral-800 transition-colors"
                                                >
                                                    Accept
                                                </button>
                                                <button
                                                    onClick={() => handleFriendAction(f.username, 'decline')}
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

                        {/* Friends List */}
                        <section className="fade-up fade-up-1">
                            <h2 className="text-sm font-semibold text-slate-700 mb-3">
                                Your connections{friendsData.friends.length > 0 && <span className="text-slate-500 font-normal"> · {friendsData.friends.length}</span>}
                            </h2>
                            {friendsData.friends.length === 0 ? (
                                <div className="bg-white border border-dashed border-sand-300 rounded-3xl px-6 py-12 text-center">
                                    <div className="w-14 h-14 rounded-2xl bg-mint-200 text-teal-800 flex items-center justify-center mx-auto mb-4">
                                        <Users className="w-6 h-6" />
                                    </div>
                                    <h3 className="font-semibold text-slate-900 text-lg">Make your first connection</h3>
                                    <p className="text-sm text-slate-600 mt-1 max-w-sm mx-auto">Search for someone, then add them from the results or while you chat. They&apos;ll show up here.</p>
                                    <Link href="/dashboard" className="inline-flex items-center gap-2 mt-5 px-5 py-2.5 bg-coral-700 text-white text-sm font-semibold rounded-full hover:bg-coral-800 transition-colors">
                                        Find people <ArrowRight className="w-4 h-4" />
                                    </Link>
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    {friendsData.friends.map(f => {
                                        const isOffline = !f.is_online;
                                        const isRinging = ringingUsername === f.username;

                                        return (
                                            <div key={f.id} className="lift p-5 bg-white border border-sand-200 rounded-3xl flex flex-col gap-4">
                                                <Link href={`/profile/${encodeURIComponent(f.username)}`} className="flex items-center gap-3 min-w-0 hover:opacity-80 transition-opacity">
                                                    <span className="relative shrink-0">
                                                        <Avatar name={f.username} image={f.profile_image} />
                                                        {f.is_online && <span className="absolute bottom-0 right-0 w-3 h-3 bg-green-500 rounded-full border-2 border-white" />}
                                                    </span>
                                                    <span className="min-w-0">
                                                        <span className="block font-semibold text-slate-900 truncate">{f.username}</span>
                                                        <span className={`block text-xs ${f.is_online ? 'text-green-700' : 'text-slate-500'}`}>
                                                            {f.is_online ? 'Online now' : 'Offline'}
                                                        </span>
                                                    </span>
                                                </Link>

                                                <div className="flex gap-2">
                                                    <Link
                                                        href={`/messages/${f.username}`}
                                                        className="flex-1 flex items-center justify-center gap-2 py-2.5 bg-teal-700 text-white text-sm font-semibold rounded-xl hover:bg-teal-800 transition-colors"
                                                    >
                                                        <MessageSquare className="w-4 h-4" />
                                                        Message
                                                    </Link>

                                                    {[
                                                        { icon: Phone, mode: 'audio', label: 'Voice call' },
                                                        { icon: Video, mode: 'video', label: 'Video call' }
                                                    ].map((btn) => (
                                                        <button
                                                            key={btn.mode}
                                                            disabled={isOffline || isRinging}
                                                            onClick={() => {
                                                                const sortedUsernames = [username, f.username].sort();
                                                                const room_name = `direct_${sortedUsernames[0]}_${sortedUsernames[1]}`;
                                                                startCall(f.username, btn.mode as 'audio' | 'video', room_name);
                                                            }}
                                                            className={`w-11 flex items-center justify-center rounded-xl border transition-colors ${isOffline
                                                                ? 'opacity-40 cursor-not-allowed border-sand-200 text-slate-400'
                                                                : isRinging
                                                                    ? 'bg-mint-100 text-teal-800 border-mint-300 animate-pulse'
                                                                    : 'border-sand-200 text-teal-800 hover:bg-mint-100 hover:border-mint-300'
                                                                }`}
                                                            title={isOffline ? `${btn.label} (they are offline)` : isRinging ? 'Ringing…' : btn.label}
                                                            aria-label={btn.label}
                                                        >
                                                            <btn.icon className="w-4 h-4" />
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        )
                                    })}
                                </div>
                            )}
                        </section>

                        {/* Sent Requests */}
                        {friendsData.sent.length > 0 && (
                            <section className="fade-up fade-up-2">
                                <h2 className="text-sm font-semibold text-slate-700 mb-3">Waiting for their answer</h2>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                    {friendsData.sent.map(f => (
                                        <div key={f.id} className="p-3 pl-4 bg-white/70 border border-sand-200 rounded-2xl flex items-center justify-between gap-3">
                                            <Link href={`/profile/${encodeURIComponent(f.username)}`} className="flex items-center gap-3 min-w-0 hover:opacity-80 transition-opacity">
                                                <Avatar name={f.username} image={f.profile_image} className="w-9 h-9 text-sm" />
                                                <span className="font-medium text-slate-700 truncate">{f.username}</span>
                                            </Link>
                                            <button
                                                onClick={() => handleFriendAction(f.username, 'cancel')}
                                                className="text-xs font-medium text-coral-800 hover:underline shrink-0 px-2 py-1"
                                            >
                                                Cancel request
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            </section>
                        )}
                    </div>
                )}
            </div>
        </main>
    );
}
