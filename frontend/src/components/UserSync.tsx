"use client";

import { useEffect } from 'react';
import { fetchApi } from '@/lib/api';

/**
 * Keeps the username saved in this browser in step with the server.
 *
 * Chats are found by both people's usernames (direct_<a>_<b>). If an account is renamed
 * (e.g. the name step after a first Google sign-in) and this browser still has the old
 * name, it opens an empty chat and the other person's messages seem to vanish.
 */
export default function UserSync() {
    useEffect(() => {
        let stored: any = null;
        try { stored = JSON.parse(localStorage.getItem('user') || 'null'); } catch { }
        if (!stored?.username || !localStorage.getItem('access_token')) return;

        fetchApi('/users/profile/')
            .then((data: any) => {
                const current = data?.user?.username;
                if (current && current !== stored.username) {
                    localStorage.setItem('user', JSON.stringify({ ...stored, username: current }));
                    window.location.reload();
                }
            })
            .catch(() => { });
    }, []);
    return null;
}
