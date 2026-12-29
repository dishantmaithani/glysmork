import type { MetadataRoute } from 'next';

/** Lets people install Glysmork from the browser (iPhone, Android, Windows, Mac). */
export default function manifest(): MetadataRoute.Manifest {
    return {
        id: '/',
        name: 'Glysmork',
        short_name: 'Glysmork',
        description: 'Describe the person you need, and our AI finds them from the community.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#0B101A',
        theme_color: '#FFFFFF',
        categories: ['social'],
        icons: [
            { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
            { name: 'Find people', url: '/dashboard' },
            { name: 'Messages', url: '/messages' },
        ],
    };
}
