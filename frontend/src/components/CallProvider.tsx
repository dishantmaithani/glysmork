"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNotification } from './NotificationProvider';
import { fetchApi } from '@/lib/api';

export type CallState = 'idle' | 'calling' | 'ringing' | 'connected' | 'ended';
// Whether audio/video is actually flowing. callState 'connected' only means the other
// person accepted; the media link can still be connecting, reconnecting or broken.
export type MediaState = 'idle' | 'connecting' | 'connected' | 'reconnecting';

interface CallContextProps {
    callState: CallState;
    mediaState: MediaState;
    /** Short message about the last call problem (offline, busy, connection lost), or null */
    callNotice: string | null;
    remoteStream: MediaStream | null;
    localStream: MediaStream | null;
    incomingCallData: IncomingCallData | null;
    duration: number;
    isMuted: boolean;
    isRemoteMuted: boolean;
    toggleMute: () => void;
    acceptCall: (existingStream?: MediaStream) => void;
    declineCall: () => void;
    endCall: () => void;
    startCall: (targetUsername: string, mode?: 'audio' | 'video', contextId?: string, existingStream?: MediaStream) => void;
}

interface IncomingCallData {
    call_id: string;
    caller_username: string;
    caller_id: number;
    mode: 'audio' | 'video';
    sdp?: RTCSessionDescriptionInit;
    context_id?: string;
    caller_image_url?: string;
    caller_interests?: string[];
}

const CallContext = createContext<CallContextProps | null>(null);

export const useCall = () => {
    const context = useContext(CallContext);
    if (!context) throw new Error("useCall must be used within CallProvider");
    return context;
};

const RING_TIMEOUT_MS = 30000;
const RECONNECT_GRACE_MS = 4000;     // 'disconnected' this long => try an ICE restart
const GIVE_UP_MS = 25000;            // still no media this long after a drop => end the call
const MAX_ICE_RESTARTS = 2;

const FALLBACK_ICE_SERVERS: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];

// Camera settings: 640x480 @ up to 24-30 fps is plenty for a phone-sized call and keeps
// the stream smooth on mobile data (the browser default could be 720p+ and stutter).
const VIDEO_CONSTRAINTS: MediaTrackConstraints = {
    width: { ideal: 640 },
    height: { ideal: 480 },
    frameRate: { ideal: 24, max: 30 },
    facingMode: 'user',
};
export const getCallMedia = (mode: 'audio' | 'video') => navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    video: mode === 'video' ? VIDEO_CONSTRAINTS : false,
});

export default function CallProvider({ children }: { children: React.ReactNode }) {
    const { sendSignal } = useNotification();
    // Always call the latest sendSignal without making effects depend on it
    const sendSignalRef = useRef(sendSignal);
    sendSignalRef.current = sendSignal;
    const signal = useCallback((type: string, payload: any) => sendSignalRef.current(type, payload), []);

    const [callState, setCallState] = useState<CallState>('idle');
    const callStateRef = useRef<CallState>('idle');

    const [incomingCallData, setIncomingCallData] = useState<IncomingCallData | null>(null);
    const incomingCallDataRef = useRef<IncomingCallData | null>(null);
    const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
    const [localStream, setLocalStreamState] = useState<MediaStream | null>(null);
    const localStreamRef = useRef<MediaStream | null>(null);

    const [mediaState, setMediaStateRaw] = useState<MediaState>('idle');
    const mediaStateRef = useRef<MediaState>('idle');
    const setMediaState = (m: MediaState) => { mediaStateRef.current = m; setMediaStateRaw(m); };
    const [callNotice, setCallNotice] = useState<string | null>(null);
    const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const showNotice = (msg: string) => {
        setCallNotice(msg);
        if (noticeTimer.current) clearTimeout(noticeTimer.current);
        noticeTimer.current = setTimeout(() => setCallNotice(null), 5000);
    };

    // Only stop camera/mic tracks we opened ourselves. A page that passes its own preview
    // stream (Roulette) keeps it: before, hanging up killed that camera and the NEXT match
    // was sent a dead camera, so the other person saw no video.
    const ownsLocalStream = useRef(false);
    const isCallerRef = useRef(false);
    const iceRestarts = useRef(0);
    const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const giveUpTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const iceServersCache = useRef<{ servers: RTCIceServer[]; expiresAt: number; forceRelay: boolean } | null>(null);

    const [isMuted, setIsMuted] = useState(false);
    const isMutedRef = useRef(false);
    const [isRemoteMuted, setIsRemoteMuted] = useState(false);
    const [duration, setDuration] = useState(0);

    const peerConnection = useRef<RTCPeerConnection | null>(null);
    const dataChannel = useRef<RTCDataChannel | null>(null);
    const activeCallId = useRef<string | null>(null);
    const durationTimer = useRef<ReturnType<typeof setInterval> | null>(null);
    const iceCandidatesBuffer = useRef<any[]>([]);
    const ringingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const setLocalStream = (s: MediaStream | null) => {
        localStreamRef.current = s;
        setLocalStreamState(s);
    };
    const setIncoming = (d: IncomingCallData | null) => {
        incomingCallDataRef.current = d;
        setIncomingCallData(d);
    };

    // STUN + time-limited TURN logins from our API. TURN relays the call through our
    // server when a direct connection is impossible (mobile data, strict NATs).
    // When the server says force_relay, every call goes through our TURN relay so the other
    // person never sees your IP address (see TURN_FORCE_RELAY in calls/views.py).
    const getIceConfig = async (): Promise<RTCConfiguration> => {
        const cached = iceServersCache.current;
        if (cached && Date.now() / 1000 < cached.expiresAt - 300) {
            return { iceServers: cached.servers, iceTransportPolicy: cached.forceRelay ? 'relay' : 'all' };
        }
        try {
            const data = await fetchApi('/calls/ice-servers/');
            const servers: RTCIceServer[] = data?.ice_servers?.length ? data.ice_servers : FALLBACK_ICE_SERVERS;
            const forceRelay = !!data?.force_relay && servers.some(sv => JSON.stringify(sv.urls).includes('turn:'));
            iceServersCache.current = {
                servers,
                expiresAt: data?.expires_at || Date.now() / 1000 + 300,
                forceRelay,
            };
            return { iceServers: servers, iceTransportPolicy: forceRelay ? 'relay' : 'all' };
        } catch {
            return { iceServers: FALLBACK_ICE_SERVERS };
        }
    };

    const clearRecoveryTimers = () => {
        if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
        if (giveUpTimer.current) clearTimeout(giveUpTimer.current);
        reconnectTimer.current = null;
        giveUpTimer.current = null;
    };

    const startDurationTimer = () => {
        if (durationTimer.current) clearInterval(durationTimer.current);
        setDuration(0);
        durationTimer.current = setInterval(() => setDuration(d => d + 1), 1000);
    };

    // Clean up connections. Uses refs so it always sees the CURRENT stream
    // (before, it captured a stale `localStream` and the camera could stay on).
    const cleanupCall = () => {
        if (durationTimer.current) clearInterval(durationTimer.current);
        durationTimer.current = null;
        if (ringingTimerRef.current) clearTimeout(ringingTimerRef.current);
        ringingTimerRef.current = null;
        if (dataChannel.current) {
            try { dataChannel.current.close(); } catch { }
            dataChannel.current = null;
        }
        if (peerConnection.current) {
            peerConnection.current.close();
            peerConnection.current = null;
        }
        clearRecoveryTimers();
        if (localStreamRef.current && ownsLocalStream.current) {
            localStreamRef.current.getTracks().forEach(track => track.stop());
        }
        ownsLocalStream.current = false;
        isCallerRef.current = false;
        iceRestarts.current = 0;
        setMediaState('idle');
        setLocalStream(null);
        setRemoteStream(null);
        setCallState('idle');
        setIncoming(null);
        activeCallId.current = null;
        setDuration(0);
        setIsMuted(false);
        isMutedRef.current = false;
        setIsRemoteMuted(false);
        iceCandidatesBuffer.current = [];
    };

    // Keep ref in sync and run the 30s ringing timeout. Depends ONLY on callState,
    // so re-renders no longer restart the timer (calls used to ring forever).
    useEffect(() => {
        callStateRef.current = callState;

        if (ringingTimerRef.current) {
            clearTimeout(ringingTimerRef.current);
            ringingTimerRef.current = null;
        }

        if (callState === 'calling' || callState === 'ringing') {
            ringingTimerRef.current = setTimeout(() => {
                console.log("[WEBRTC] 30 seconds timeout reached. Ending call automatically.");
                if (activeCallId.current) {
                    signal(callStateRef.current === 'calling' ? 'call_end' : 'call_decline', { call_id: activeCallId.current });
                }
                cleanupCall();
            }, RING_TIMEOUT_MS);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [callState]);

    const drainIceCandidates = async (pc: RTCPeerConnection) => {
        while (iceCandidatesBuffer.current.length > 0) {
            const candidate = iceCandidatesBuffer.current.shift();
            try {
                await pc.addIceCandidate(new RTCIceCandidate(candidate));
            } catch (err) {
                console.error("[WEBRTC ERROR] Error adding buffered ice candidate", err);
            }
        }
    };

    const attachDataChannel = (channel: RTCDataChannel) => {
        dataChannel.current = channel;
        channel.onmessage = (e) => {
            try {
                const data = JSON.parse(e.data);
                if (data.type === 'mute_state') setIsRemoteMuted(!!data.isMuted);
            } catch { }
        };
        channel.onopen = () => {
            // Tell the other side our current mute state as soon as the channel opens
            try { channel.send(JSON.stringify({ type: 'mute_state', isMuted: isMutedRef.current })); } catch { }
        };
    };

    // Caller only (avoids both sides restarting at once): get fresh network paths and
    // send a new offer over the existing call.
    const restartIce = async () => {
        const pc = peerConnection.current;
        if (!pc || !activeCallId.current || !isCallerRef.current) return;
        if (iceRestarts.current >= MAX_ICE_RESTARTS) return;
        iceRestarts.current += 1;
        try {
            const offer = await pc.createOffer({ iceRestart: true });
            await pc.setLocalDescription(offer);
            signal('call_renegotiate', { call_id: activeCallId.current, sdp: offer });
        } catch (err) {
            console.error('[WEBRTC] ICE restart failed', err);
        }
    };

    const onMediaLost = () => {
        if (!activeCallId.current) return;
        setMediaState('reconnecting');
        if (!reconnectTimer.current) {
            reconnectTimer.current = setTimeout(() => {
                reconnectTimer.current = null;
                if (mediaStateRef.current !== 'connected') restartIce();
            }, RECONNECT_GRACE_MS);
        }
        if (!giveUpTimer.current) {
            giveUpTimer.current = setTimeout(() => {
                giveUpTimer.current = null;
                if (mediaStateRef.current !== 'connected' && activeCallId.current) {
                    showNotice('Connection lost. The call was ended.');
                    signal('call_end', { call_id: activeCallId.current });
                    cleanupCall();
                }
            }, GIVE_UP_MS);
        }
    };

    // After answering, give the media link a fair chance; if it never connects, run the
    // same recovery (ICE restart by the caller, then end with a message).
    const onMediaLostIfNoMedia = () => {
        setTimeout(() => {
            if (activeCallId.current && callStateRef.current === 'connected'
                && mediaStateRef.current === 'connecting') {
                onMediaLost();
            }
        }, 12000);
    };

    const setupPeerConnection = async () => {
        const pc = new RTCPeerConnection(await getIceConfig());

        pc.onicecandidate = (event) => {
            if (event.candidate && activeCallId.current) {
                signal('ice_candidate', {
                    call_id: activeCallId.current,
                    candidate: event.candidate,
                });
            }
        };

        pc.ontrack = (event) => {
            setRemoteStream(event.streams[0]);
        };

        // Callee side: receive the caller's data channel. (Before, it was never stored,
        // so the callee's mute state was never sent to the caller.)
        pc.ondatachannel = (event) => attachDataChannel(event.channel);

        pc.onconnectionstatechange = () => {
            if (peerConnection.current !== pc) return;
            const st = pc.connectionState;
            if (st === 'connected') {
                clearRecoveryTimers();
                iceRestarts.current = 0;
                setMediaState('connected');
                setCallState('connected');
            } else if (st === 'disconnected' || st === 'failed') {
                // Network dropped or the path broke: show "Reconnecting", try an ICE
                // restart, and end the call cleanly if it can't recover.
                console.warn(`[WEBRTC] connection ${st}`);
                onMediaLost();
                if (st === 'failed') restartIce();
            }
        };

        peerConnection.current = pc;
        return pc;
    };

    useEffect(() => {
        const handleIncomingCall = (e: any) => {
            const data = e.detail;
            if (!data?.call_id) return;

            if (callStateRef.current === 'calling'
                && incomingCallDataRef.current?.caller_username === data.caller_username) {
                // "Glare": we are calling them while they call us (both sides auto-dial in
                // video sessions). Resolve deterministically so exactly ONE call survives.
                let me = '';
                try { me = JSON.parse(localStorage.getItem('user') || '{}')?.username || ''; } catch { }
                if (me && me < data.caller_username) {
                    signal('call_decline', { call_id: data.call_id }); // keep our outgoing call
                    return;
                }
                // Drop our own outgoing offer (keep the camera stream) and take theirs.
                if (activeCallId.current) signal('call_end', { call_id: activeCallId.current });
                if (dataChannel.current) { try { dataChannel.current.close(); } catch { } dataChannel.current = null; }
                if (peerConnection.current) { peerConnection.current.close(); peerConnection.current = null; }
                iceCandidatesBuffer.current = [];
            } else if (callStateRef.current !== 'idle') {
                // Busy with another call: decline the new one
                signal('call_decline', { call_id: data.call_id });
                return;
            }
            setIncoming(data);
            activeCallId.current = data.call_id;
            setCallState('ringing');
        };

        const handleCallAnswered = async (e: any) => {
            const data = e.detail;
            if (data?.call_id && data.call_id !== activeCallId.current) return;
            if (peerConnection.current && data.sdp_answer) {
                try {
                    await peerConnection.current.setRemoteDescription(new RTCSessionDescription(data.sdp_answer));
                    setCallState('connected');
                    if (mediaStateRef.current !== 'connected') setMediaState('connecting');
                    await drainIceCandidates(peerConnection.current);
                    startDurationTimer();
                    onMediaLostIfNoMedia();
                } catch (err) {
                    console.error("[WEBRTC ERROR] Failed to set remote description:", err);
                }
            }
        };

        const handleIceCandidate = async (e: any) => {
            const data = e.detail;
            if (data.call_id !== activeCallId.current) return;

            if (peerConnection.current && peerConnection.current.remoteDescription) {
                try {
                    await peerConnection.current.addIceCandidate(new RTCIceCandidate(data.candidate));
                } catch (err) {
                    console.error("[WEBRTC ERROR] Error adding ice candidate", err);
                }
            } else {
                iceCandidatesBuffer.current.push(data.candidate);
            }
        };

        // Only react to signals for OUR call. (Before, any call_ended/declined event —
        // even for a different call — tore down whatever call was active.)
        const handleCallDeclined = (e: any) => {
            if (activeCallId.current && e.detail?.call_id === activeCallId.current) cleanupCall();
        };

        const handleCallEnded = (e: any) => {
            if (activeCallId.current && e.detail?.call_id === activeCallId.current) cleanupCall();
        };

        // The server could not deliver our call (they're offline or already in a call).
        // Before, this was ignored and the caller sat on "Calling..." for 30 seconds.
        const handleCallFailed = (e: any) => {
            const data = e.detail;
            if (!activeCallId.current || data?.call_id !== activeCallId.current) return;
            if (callStateRef.current !== 'calling') return;
            const reason = data?.reason || '';
            showNotice(/busy/i.test(reason) ? 'They are on another call right now.'
                : /offline/i.test(reason) ? 'They are offline right now.'
                : 'The call could not be connected.');
            cleanupCall();
        };

        // ICE restart: the caller sends a new offer over the same call; we answer it.
        const handleRenegotiate = async (e: any) => {
            const data = e.detail;
            const pc = peerConnection.current;
            if (!pc || !data?.sdp || data.call_id !== activeCallId.current) return;
            try {
                await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
                if (data.sdp.type === 'offer') {
                    const answer = await pc.createAnswer();
                    await pc.setLocalDescription(answer);
                    signal('call_renegotiate', { call_id: activeCallId.current, sdp: answer });
                }
                await drainIceCandidates(pc);
            } catch (err) {
                console.error('[WEBRTC] renegotiation failed', err);
            }
        };

        window.addEventListener('sys_call_failed', handleCallFailed);
        window.addEventListener('sys_call_renegotiate', handleRenegotiate);
        window.addEventListener('sys_incoming_call', handleIncomingCall);
        window.addEventListener('sys_call_answered', handleCallAnswered);
        window.addEventListener('sys_ice_candidate', handleIceCandidate);
        window.addEventListener('sys_call_declined', handleCallDeclined);
        window.addEventListener('sys_call_ended', handleCallEnded);

        return () => {
            window.removeEventListener('sys_call_failed', handleCallFailed);
            window.removeEventListener('sys_call_renegotiate', handleRenegotiate);
            window.removeEventListener('sys_incoming_call', handleIncomingCall);
            window.removeEventListener('sys_call_answered', handleCallAnswered);
            window.removeEventListener('sys_ice_candidate', handleIceCandidate);
            window.removeEventListener('sys_call_declined', handleCallDeclined);
            window.removeEventListener('sys_call_ended', handleCallEnded);
        };
        // Handlers only use refs + stable helpers, so register once.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Stop camera/mic if the provider ever unmounts mid-call
    useEffect(() => () => {
        if (activeCallId.current) signal('call_end', { call_id: activeCallId.current });
        cleanupCall();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const getMedia = async (mode: 'audio' | 'video' = 'audio') => {
        try {
            const stream = await getCallMedia(mode);
            ownsLocalStream.current = true;
            setLocalStream(stream);
            return stream;
        } catch (err) {
            console.error("Failed to get media", err);
            return null;
        }
    };

    const startCallImpl = async (targetUsername: string, mode: 'audio' | 'video' = 'audio', contextId?: string, existingStream?: MediaStream) => {
        if (callStateRef.current !== 'idle') {
            console.warn("[WEBRTC] Already in a call; ignoring startCall");
            return;
        }
        // Claim the call slot right away so a double click / second auto-dial can't start
        // a parallel call while we wait for the camera and ICE servers.
        callStateRef.current = 'calling';
        const stream = existingStream || await getMedia(mode);
        if (existingStream) { ownsLocalStream.current = false; setLocalStream(existingStream); }
        if (!stream) {
            callStateRef.current = 'idle';
            showNotice('Could not access your camera or microphone.');
            return;
        }

        isCallerRef.current = true;
        const pc = await setupPeerConnection();
        stream.getTracks().forEach(track => pc.addTrack(track, stream));

        // Caller side data channel (mute state in both directions)
        attachDataChannel(pc.createDataChannel('controls'));

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        const tempCallId = crypto.randomUUID();
        activeCallId.current = tempCallId;

        setIncoming({
            call_id: tempCallId,
            caller_username: targetUsername,
            caller_id: 0,
            mode,
            context_id: contextId
        });
        setCallState('calling');
        setMediaState('connecting');

        signal('call_offer', {
            to_username: targetUsername,
            call_id: tempCallId,
            sdp: offer,
            mode,
            context_id: contextId
        });
    };

    const acceptCallImpl = async (existingStream?: MediaStream) => {
        const incoming = incomingCallDataRef.current;
        if (!incoming || !incoming.sdp) {
            console.error("[WEBRTC ERROR] No incoming call data or SDP available to accept!");
            return;
        }

        const stream = existingStream || await getMedia(incoming.mode);
        if (existingStream) { ownsLocalStream.current = false; setLocalStream(existingStream); }
        if (!stream) {
            showNotice('Could not access your camera or microphone. Check permissions and close other tabs using it.');
            return;
        }

        isCallerRef.current = false;
        const pc = await setupPeerConnection();
        stream.getTracks().forEach(track => pc.addTrack(track, stream));

        try {
            await pc.setRemoteDescription(new RTCSessionDescription(incoming.sdp));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await drainIceCandidates(pc);

            signal('call_answer', {
                call_id: incoming.call_id,
                sdp_answer: answer
            });

            setCallState('connected');
            if (mediaStateRef.current !== 'connected') setMediaState('connecting');
            startDurationTimer();
            // If media never starts (e.g. no route at all), don't leave a black screen forever
            onMediaLostIfNoMedia();
        } catch (err) {
            console.error("[WEBRTC ERROR] Error during acceptCall flow:", err);
        }
    };

    const declineCallImpl = () => {
        if (activeCallId.current) {
            signal('call_decline', { call_id: activeCallId.current });
        }
        cleanupCall();
    };

    const endCallImpl = () => {
        if (activeCallId.current) {
            signal('call_end', { call_id: activeCallId.current });
        }
        // Nothing to clean up if there was never a call (cheap no-op)
        if (callStateRef.current !== 'idle' || localStreamRef.current || peerConnection.current) {
            cleanupCall();
        }
    };

    const toggleMuteImpl = () => {
        const stream = localStreamRef.current;
        if (!stream) return;
        const audioTracks = stream.getAudioTracks();
        if (audioTracks.length === 0) return;
        const newMutedState = !isMutedRef.current;
        audioTracks.forEach(t => { t.enabled = !newMutedState; });
        isMutedRef.current = newMutedState;
        setIsMuted(newMutedState);
        if (dataChannel.current && dataChannel.current.readyState === 'open') {
            dataChannel.current.send(JSON.stringify({ type: 'mute_state', isMuted: newMutedState }));
        }
    };

    // Stable function identities. Pages put these in effect dependency lists; when they
    // changed on every render, the chat room's effect cleanup ran endCall() and hung up
    // calls almost immediately after they started.
    const implRef = useRef({ startCallImpl, acceptCallImpl, declineCallImpl, endCallImpl, toggleMuteImpl });
    implRef.current = { startCallImpl, acceptCallImpl, declineCallImpl, endCallImpl, toggleMuteImpl };

    // Safety notice before video calls (sextortion by screen recording is the most common
    // harm on video-chat services in India). Shown before the first video call, then every 30 days.
    const VIDEO_ACK_KEY = 'glysmork_video_safety_ack';
    const VIDEO_ACK_DAYS = 30;
    const [pendingVideo, setPendingVideo] = useState<null | (() => void)>(null);
    const videoAcked = () => {
        try {
            const t = Number(localStorage.getItem(VIDEO_ACK_KEY) || 0);
            return Date.now() - t < VIDEO_ACK_DAYS * 86400000;
        } catch { return false; }
    };
    const withVideoNotice = (mode: string | undefined, go: () => void) => {
        if (mode !== 'video' || videoAcked()) { go(); return; }
        setPendingVideo(() => go);
    };

    const startCall = useCallback((t: string, m?: 'audio' | 'video', c?: string, s?: MediaStream) => {
        withVideoNotice(m, () => implRef.current.startCallImpl(t, m, c, s));
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const acceptCall = useCallback((s?: MediaStream) => {
        withVideoNotice(incomingCallDataRef.current?.mode, () => implRef.current.acceptCallImpl(s));
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const declineCall = useCallback(() => implRef.current.declineCallImpl(), []);
    const endCall = useCallback(() => implRef.current.endCallImpl(), []);
    const toggleMute = useCallback(() => implRef.current.toggleMuteImpl(), []);

    const value = useMemo(() => ({
        callState, mediaState, callNotice, remoteStream, localStream, incomingCallData, duration, isMuted, isRemoteMuted,
        toggleMute, acceptCall, declineCall, endCall, startCall,
    }), [callState, mediaState, callNotice, remoteStream, localStream, incomingCallData, duration, isMuted, isRemoteMuted,
        toggleMute, acceptCall, declineCall, endCall, startCall]);

    return (
        <CallContext.Provider value={value}>
            {children}
            {pendingVideo && (
                <div role="dialog" aria-modal="true" aria-labelledby="video-safety-title" className="fixed inset-0 z-[10002] flex items-center justify-center bg-black/50 p-4">
                    <div className="max-w-sm w-full rounded-3xl bg-white p-6 shadow-xl text-slate-700">
                        <h2 id="video-safety-title" className="text-lg font-bold text-slate-900">Before your video call</h2>
                        <ul className="mt-3 space-y-2 text-sm list-disc pl-5">
                            <li><strong>Rules:</strong> no nudity or sexual acts, no harassment, and no one under 18. Breaking them gets you banned.</li>
                            <li>The other person can <strong>record or screenshot</strong> the call on their own device.</li>
                            <li>Never undress or do anything on camera you wouldn&apos;t want shared.</li>
                            <li>If anyone threatens to share a video or asks for money, <strong>don&apos;t pay</strong>. End the call, use <strong>Report → Blackmail</strong>, and call the cyber crime helpline <strong>1930</strong>.</li>
                        </ul>
                        <div className="mt-5 flex gap-2">
                            <button
                                onClick={() => { try { localStorage.setItem(VIDEO_ACK_KEY, String(Date.now())); } catch {} const go = pendingVideo; setPendingVideo(null); go(); }}
                                className="flex-1 px-4 py-2.5 rounded-full bg-slate-900 text-white text-sm font-semibold"
                            >I understand, continue</button>
                            <button onClick={() => setPendingVideo(null)} className="px-4 py-2.5 rounded-full border border-slate-200 text-sm">Cancel</button>
                        </div>
                        <a href="/community-guidelines" target="_blank" className="mt-3 block text-xs text-center underline text-slate-500">Safety tips</a>
                    </div>
                </div>
            )}
            {callNotice && (
                <div role="status" className="fixed top-6 left-1/2 -translate-x-1/2 z-[10001] bg-slate-900 text-white text-sm font-medium px-5 py-3 rounded-full shadow-lg">
                    {callNotice}
                </div>
            )}
        </CallContext.Provider>
    );
}
