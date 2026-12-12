'use client';
import { useState, useEffect } from 'react';
import { User, MessageSquare, ArrowLeft } from 'lucide-react';
import Header from '@/components/Header';
import Avatar from '@/components/Avatar';
import { fetchApi } from '@/lib/api';

export default function DiscoveryPage() {
    const [discoveryResults, setDiscoveryResults] = useState<any[]>([]);
    const [searchingIntent, setSearchingIntent] = useState<string>('');
    const [friendRequested, setFriendRequested] = useState<Set<string>>(new Set());
    const [ringingUsername, setRingingUsername] = useState<string | null>(null);
    // e.g. "Offline search saved — we'll notify you if more people match"
    const [notice, setNotice] = useState<string | null>(null);

    const getUsername = () => {
        const u = localStorage.getItem('user');
        if (u) {
            try { return JSON.parse(u).username; } catch { }
        }
        return null;
    };

    // Load from sessionStorage
    useEffect(() => {
        try {
            const storedResults = sessionStorage.getItem('glysmork_discovery_results');
            if (storedResults) {
                const parsed = JSON.parse(storedResults);
                if (parsed && parsed.length > 0) setDiscoveryResults(parsed);
            }
            
            const storedIntent = sessionStorage.getItem('glysmork_searching_intent');
            if (storedIntent) {
                setSearchingIntent(storedIntent);
                // Clear it so Dashboard doesn't restart search on back navigation
                sessionStorage.removeItem('glysmork_searching_intent');
            }
            const storedNotice = sessionStorage.getItem('glysmork_discovery_notice');
            if (storedNotice) {
                setNotice(storedNotice);
                sessionStorage.removeItem('glysmork_discovery_notice');
            }
        } catch { }
    }, []);

    const startCall = (partner: string, type: 'audio' | 'video', roomName: string) => {
        // Redirect to video call interface
        window.location.href = `/chat/room?id=${roomName}&mode=${type}&partner=${partner}`;
    };

    const endCall = () => {
        setRingingUsername(null);
    };

    return (
        <main className="min-h-screen relative bg-glysmork text-slate-900 overflow-y-auto selection:bg-teal-600/30 font-sans">
            <Header />

            <div className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-24 pb-20">
                <div className="flex justify-between items-center mb-8">
                    <div>
                        <button 
                            onClick={() => window.location.href = '/dashboard'}
                            className="flex items-center gap-2 text-slate-600 hover:text-slate-900 font-medium text-sm mb-3 transition-colors"
                        >
                            <ArrowLeft className="w-4 h-4" /> New search
                        </button>
                        <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
                            Results
                        </h1>
                        <div className="mt-1 flex flex-wrap items-center gap-4">
                            {searchingIntent && <p className="text-slate-600 text-sm">Best matches for &ldquo;{searchingIntent}&rdquo;</p>}
                        </div>
                        {notice && (
                            <p className="mt-3 text-sm font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2 inline-block">
                                {notice}
                            </p>
                        )}
                    </div>
                </div>

                {discoveryResults.length === 0 ? (
                    <div className="py-20 text-center text-slate-600 font-medium">
                        No results yet. <a href="/dashboard" className="text-slate-900 underline underline-offset-2">Start a search</a> to find people.
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                        {discoveryResults.map((result, idx) => (
                            <div
                                key={result.username}
                                className="lift fade-up bg-white border border-sand-200 p-5 flex flex-col rounded-3xl"
                                style={{ animationDelay: `${Math.min(idx, 5) * 40}ms` }}
                            >
                                <div className="flex items-center gap-3 mb-4">
                                    <span className="relative shrink-0">
                                        <Avatar name={result.username} />
                                        {result.is_online && <span className="absolute bottom-0 right-0 w-3 h-3 bg-green-500 rounded-full border-2 border-white" />}
                                    </span>
                                    <div className="min-w-0 flex-1">
                                        <h2 className="text-slate-900 font-semibold text-lg leading-tight truncate">{result.username}</h2>
                                        <span className={`text-xs ${result.is_online ? 'text-green-700' : 'text-slate-500'}`}>
                                            {result.is_online ? 'Online now' : 'Offline'}
                                        </span>
                                    </div>
                                    <span className={`shrink-0 text-xs font-semibold px-2.5 py-1 rounded-full ${result.score >= 75 ? 'text-teal-800 bg-mint-200' : result.score >= 50 ? 'text-coral-900 bg-peach-200' : 'text-slate-600 bg-sand-100'}`}>
                                        {result.score}% match
                                    </span>
                                </div>

                                {/* What matched. ("matched_via_ast" is an internal label an older server sends; never show it.) */}
                                {(result.match_tags || []).filter((t: string) => !t.startsWith('matched_via')).length > 0 && (
                                    <div className="flex flex-wrap gap-1.5 mb-3">
                                        {(result.match_tags || []).filter((t: string) => !t.startsWith('matched_via')).map((tag: string) => (
                                            <span key={tag} className="text-xs font-medium text-teal-800 bg-mint-100 border border-mint-200 px-2.5 py-0.5 rounded-full">
                                                {tag}
                                            </span>
                                        ))}
                                    </div>
                                )}

                                <p className="text-slate-700 text-sm mb-4 line-clamp-3 leading-relaxed">
                                    {result.reason}
                                </p>

                                <dl className="mb-4 space-y-1.5 text-sm">
                                    {result.expertise?.length > 0 && (
                                        <div className="flex gap-2">
                                            <dt className="text-slate-500 shrink-0 w-14">Skills</dt>
                                            <dd className="text-slate-800 min-w-0 truncate">{result.expertise.join(', ')}</dd>
                                        </div>
                                    )}
                                    {result.interests?.length > 0 && (
                                        <div className="flex gap-2">
                                            <dt className="text-slate-500 shrink-0 w-14">Likes</dt>
                                            <dd className="text-slate-800 min-w-0 truncate">{result.interests.join(', ')}</dd>
                                        </div>
                                    )}
                                </dl>

                                <div className="mt-auto pt-4 border-t border-sand-200 space-y-2">
                                    <div className="grid grid-cols-2 gap-2">
                                        <button
                                            onClick={() => {
                                                fetchApi('/matchmaking/notify/', {
                                                    method: 'POST',
                                                    body: JSON.stringify({
                                                        sender: getUsername(),
                                                        receiver: result.username,
                                                        room_name: `direct_${[getUsername(), result.username].sort().join('_')}`,
                                                    }),
                                                }).catch(() => { });
                                                window.location.href = `/messages/${result.username}`;
                                            }}
                                            className="flex items-center justify-center gap-2 py-2.5 bg-teal-700 text-white hover:bg-teal-800 transition-colors font-semibold text-sm rounded-full"
                                        >
                                            <MessageSquare className="w-4 h-4" />
                                            Message
                                        </button>
                                        <button
                                            onClick={async () => {
                                                if (friendRequested.has(result.username)) return;
                                                try {
                                                    await fetchApi('/matchmaking/friends/', {
                                                        method: 'POST',
                                                        body: JSON.stringify({
                                                            username: getUsername(),
                                                            target_username: result.username,
                                                            action: 'request',
                                                        }),
                                                    });
                                                    setFriendRequested(prev => new Set([...prev, result.username]));
                                                } catch { }
                                            }}
                                            className={`flex items-center justify-center gap-2 py-2.5 border transition-colors font-semibold text-sm rounded-full ${friendRequested.has(result.username)
                                                ? 'bg-mint-100 border-mint-200 text-teal-800 cursor-default'
                                                : 'bg-white border-sand-300 text-slate-800 hover:border-teal-700'
                                                }`}
                                        >
                                            <User className="w-3.5 h-3.5" />
                                            {friendRequested.has(result.username) ? 'Request sent' : 'Connect'}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </main>
    );
}
