"use client";

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { LogOut, User, Mail, Users, BarChart3, Network, Gem, Menu, X } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { usePathname } from 'next/navigation'; 
import { useNotification } from './NotificationProvider';
import { fetchApi } from '@/lib/api';

export default function Header() {
    const { onlineStatus } = useNotification();
    const [username, setUsername] = useState<string | null>(null);
    const [unreadCount, setUnreadCount] = useState(0);
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
    const pathname = usePathname();

    useEffect(() => {
        setIsMobileMenuOpen(false);
    }, [pathname]);

    useEffect(() => {
        const u = localStorage.getItem('user');
        if (u) {
            try {
                const userData = JSON.parse(u);
                setUsername(userData.username);
                fetchUnreadCount(userData.username);
            } catch (e) {
                console.error("Failed to parse user data in header");
            }
        }

        const handleUpdate = () => {
            const stored = localStorage.getItem('user');
            if (stored) {
                const userData = JSON.parse(stored);
                fetchUnreadCount(userData.username);
            }
        };

        window.addEventListener('sys_friend_message', handleUpdate);
        return () => window.removeEventListener('sys_friend_message', handleUpdate);
    }, []);

    const fetchUnreadCount = async (uname: string) => {
        try {
            const data = await fetchApi(`/matchmaking/notifications/?username=${encodeURIComponent(uname)}`);
            setUnreadCount(data.notifications?.length || 0);
        } catch {}
    };

    const handleLogout = () => {
        localStorage.removeItem('user');
        localStorage.removeItem('access_token');
        localStorage.removeItem('refresh_token');
        window.location.replace('/login?logout=true');
    };

    return (
        <header className="fixed top-0 left-0 right-0 h-16 px-4 sm:px-6 z-50 flex justify-between items-center bg-white/95 border-b border-slate-200">
            {/* Logo */}
            <div>
                <Link href="/dashboard" className="flex items-center gap-1.5 md:gap-2 group transition-opacity hover:opacity-80">
                    <span className="font-bold text-[20px] text-slate-900 tracking-tight">Glysmork</span>
                    <Network className="text-slate-400 w-4 h-4" />
                </Link>
            </div>

            {/* Nav */}
            <nav className="flex items-center gap-2">
                    {username ? (
                        <>
                            {/* Mobile Toggles */}
                            <div className="flex md:hidden items-center gap-2">
                                <Link
                                    href="/messages"
                                    className="w-10 h-10 flex items-center justify-center rounded-full bg-white/80 border border-slate-200/60 hover:bg-slate-50 transition-all text-slate-500 relative shrink-0 shadow-sm"
                                >
                                    <Mail size={18} />
                                    {unreadCount > 0 && (
                                        <div className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 bg-rose-500 border-2 border-white rounded-full flex items-center justify-center">
                                            <span className="text-[7px] font-bold text-white leading-none">{unreadCount > 9 ? '9+' : unreadCount}</span>
                                        </div>
                                    )}
                                </Link>
                                <button
                                    onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                                    className="w-10 h-10 flex items-center justify-center rounded-full bg-white/80 border border-slate-200/60 transition-all text-slate-500 shrink-0 shadow-sm"
                                    title="Menu"
                                >
                                    {isMobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
                                </button>
                            </div>

                            {/* Desktop Nav — labelled links instead of bare icons */}
                            <div className="hidden md:flex items-center gap-1 text-sm">
                                {[
                                    { href: '/dashboard', label: 'Search' },
                                    { href: '/friends', label: 'Connections' },
                                    { href: '/messages', label: 'Messages', badge: unreadCount },
                                    { href: '/wallet', label: 'Plan' },
                                ].map(l => (
                                    <Link
                                        key={l.href}
                                        href={l.href}
                                        className={`relative px-3 py-2 rounded-lg font-medium transition-colors ${pathname === l.href ? 'text-slate-900 bg-slate-100' : 'text-slate-500 hover:text-slate-900 hover:bg-slate-50'}`}
                                    >
                                        {l.label}
                                        {!!l.badge && l.badge > 0 && (
                                            <span className="ml-1.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold align-middle">
                                                {l.badge > 9 ? '9+' : l.badge}
                                            </span>
                                        )}
                                    </Link>
                                ))}
                                <Link
                                    href="/profile"
                                    title={onlineStatus ? 'Connected' : 'Reconnecting…'}
                                    className={`ml-2 flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-full border transition-colors ${pathname === '/profile' ? 'border-slate-400' : 'border-slate-200 hover:border-slate-400'}`}
                                >
                                    <span className="w-7 h-7 rounded-full bg-slate-900 text-white text-xs font-semibold flex items-center justify-center uppercase">
                                        {username.slice(0, 1)}
                                    </span>
                                    <span className="font-medium text-slate-700 max-w-[140px] truncate">{username}</span>
                                    <span className={`w-2 h-2 rounded-full ${onlineStatus ? 'bg-green-500' : 'bg-amber-400'}`} />
                                </Link>
                                <button
                                    onClick={handleLogout}
                                    className="w-9 h-9 flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 transition-colors"
                                    title="Sign out"
                                    aria-label="Sign out"
                                >
                                    <LogOut size={17} />
                                </button>
                            </div>
                        </>
                    ) : (
                        <div className="flex items-center gap-3">
                            <Link
                                href="/login"
                                className="px-5 py-2 rounded-full bg-slate-900 text-white hover:bg-slate-800 transition-colors font-semibold text-sm flex items-center gap-2"
                            >
                                <User size={16} />
                                Sign In
                            </Link>
                        </div>
                    )}
            </nav>

            {/* Mobile Dropdown Menu */}
            <AnimatePresence>
                {username && isMobileMenuOpen && (
                    <motion.div
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.12 }}
                        className="absolute top-full left-0 right-0 bg-white border-b border-slate-200 shadow-lg md:hidden flex flex-col p-3 gap-1 z-40 origin-top"
                    >
                        <Link href="/dashboard" className="flex items-center gap-3 px-4 py-3 rounded-xl hover:bg-slate-50 text-slate-700 font-medium border border-transparent hover:border-slate-100 transition-all">
                            <Network size={18} className="text-slate-400" /> Search
                        </Link>
                        <Link href="/profile" className="flex items-center gap-3 px-4 py-3 rounded-xl hover:bg-slate-50 text-slate-700 font-medium border border-transparent hover:border-slate-100 transition-all">
                            <User size={18} className="text-slate-400" /> Profile
                        </Link>
                        <Link href="/friends" className="flex items-center gap-3 px-4 py-3 rounded-xl hover:bg-slate-50 text-slate-700 font-medium border border-transparent hover:border-slate-100 transition-all">
                            <Users size={18} className="text-slate-400" /> Connections
                        </Link>
                        <Link href="/wallet" className="flex items-center gap-3 px-4 py-3 rounded-xl hover:bg-slate-50 text-slate-700 font-medium border border-transparent hover:border-slate-100 transition-all">
                            <Gem size={18} className="text-slate-400" /> Plan
                        </Link>
                        <Link href="/analytics" className="flex items-center gap-3 px-4 py-3 rounded-xl hover:bg-slate-50 text-slate-700 font-medium border border-transparent hover:border-slate-100 transition-all">
                            <BarChart3 size={18} className="text-slate-400" /> Analytics
                        </Link>
                        <hr className="my-1 border-slate-100" />
                        <button onClick={handleLogout} className="flex items-center gap-3 px-4 py-3 rounded-xl hover:bg-rose-50 text-rose-600 font-medium border border-transparent hover:border-rose-100 transition-all text-left w-full">
                            <LogOut size={18} className="text-rose-400" /> Sign Out
                        </button>
                    </motion.div>
                )}
            </AnimatePresence>
        </header>
    );
}
