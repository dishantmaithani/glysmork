"use client";

import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Mic, MicOff, PhoneOff, Video, VideoOff, Maximize2, Minimize2 } from 'lucide-react';
import { useCall } from './CallProvider';

export default function ActiveCallUI() {
    const { 
        callState, 
        mediaState,
        duration, 
        isMuted, 
        isRemoteMuted, 
        toggleMute, 
        endCall, 
        remoteStream, 
        localStream,
        incomingCallData 
    } = useCall();
    
    // Media Refs
    const audioRef = useRef<HTMLAudioElement>(null);
    const remoteVideoRef = useRef<HTMLVideoElement>(null);
    const localVideoRef = useRef<HTMLVideoElement>(null);
    // Show the other person's whole picture by default. "Fill" crops it to fill the screen,
    // which zoomed in a lot when a phone (tall video) called a PC (wide screen) or the reverse.
    const [fill, setFill] = useState(false);
    // Browsers (iPhone Safari especially) sometimes refuse to start video with sound on
    // their own. Then we show a "Tap to start video" button instead of a black screen.
    const [needsTap, setNeedsTap] = useState(false);
    // On video calls the controls float over the picture and hide after a few seconds;
    // tapping the video brings them back (like WhatsApp), so faces aren't covered.
    const [controlsVisible, setControlsVisible] = useState(true);
    const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const showControls = () => {
        setControlsVisible(true);
        if (hideTimer.current) clearTimeout(hideTimer.current);
        hideTimer.current = setTimeout(() => setControlsVisible(false), 4000);
    };
    useEffect(() => {
        if (callState === 'connected' && incomingCallData?.mode === 'video') showControls();
        return () => { if (hideTimer.current) clearTimeout(hideTimer.current); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [callState]);
    const playRemote = () => {
        const el = (incomingCallData?.mode === 'video' ? remoteVideoRef.current : audioRef.current) as HTMLMediaElement | null;
        el?.play().then(() => setNeedsTap(false)).catch(() => setNeedsTap(true));
    };

    useEffect(() => {
        if (remoteStream) {
            if (incomingCallData?.mode === 'video' && remoteVideoRef.current) {
                if (remoteVideoRef.current.srcObject !== remoteStream) remoteVideoRef.current.srcObject = remoteStream;
                playRemote();
            } 
            // Fallback for audio mode or if video wasn't hooked
            if (incomingCallData?.mode !== 'video' && audioRef.current) {
                if (audioRef.current.srcObject !== remoteStream) audioRef.current.srcObject = remoteStream;
                playRemote();
            }
        }
    }, [remoteStream, incomingCallData?.mode, callState]);

    useEffect(() => {
        if (localStream && incomingCallData?.mode === 'video' && localVideoRef.current) {
            localVideoRef.current.srcObject = localStream;
        }
    }, [localStream, incomingCallData?.mode, callState]);

    if ((callState !== 'connected' && callState !== 'calling') || !incomingCallData) return null;
    
    // Do not show the global active call UI if we are on the video-match page (it has its own UI)
    if (typeof window !== 'undefined' && window.location.pathname === '/video-match') return null;

    const formattedDuration = callState === 'calling' 
        ? "DIALING..." 
        : `${Math.floor(duration / 60)}:${(duration % 60).toString().padStart(2, '0')}`;

    const isVideo = incomingCallData.mode === 'video';

    return (
        <AnimatePresence>
            <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-[10000] bg-[#f6f7f5] flex flex-col items-center justify-center overflow-hidden"
            >
                {!isVideo && <audio ref={audioRef} autoPlay />}

                {/* Ambient background (voice calls only: on video it washed the picture out) */}
                {!isVideo && (
                    <div className="absolute inset-0 bg-gradient-to-br from-[#dcedec]/50 via-white/50 to-[#fadac0]/50 pointer-events-none z-10" />
                )}

                {/* Video Streams Container */}
                {isVideo && (
                    <div className="absolute inset-0 z-0 bg-black">
                        {/* Remote Video (Full Screen) */}
                        <video 
                            ref={remoteVideoRef} 
                            autoPlay 
                            playsInline 
                            onClick={() => (controlsVisible ? setControlsVisible(false) : showControls())}
                            className={`w-full h-full ${fill ? 'object-cover' : 'object-contain'}`}
                        />

                        
                        {/* Local Video (Floating PiP) */}
                        <div className="absolute top-14 right-3 sm:top-8 sm:right-8 w-24 h-32 sm:w-32 sm:h-44 bg-slate-900 border-2 border-white/80 rounded-2xl overflow-hidden shadow-[0_10px_40px_-10px_rgba(0,0,0,0.3)] z-20">
                            <video 
                                ref={localVideoRef} 
                                autoPlay 
                                playsInline 
                                muted 
                                className="w-full h-full object-cover -scale-x-100" 
                            />
                        </div>
                    </div>
                )}

                {/* Media status: answered but video not flowing yet, or recovering from a drop */}
                {callState === 'connected' && (mediaState === 'connecting' || mediaState === 'reconnecting') && (
                    <div className="absolute inset-x-0 top-1/3 z-30 flex justify-center pointer-events-none">
                        <div className="flex items-center gap-3 bg-black/60 text-white text-sm font-medium px-5 py-3 rounded-full">
                            <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                            {mediaState === 'reconnecting' ? 'Reconnecting…' : 'Connecting…'}
                        </div>
                    </div>
                )}
                {needsTap && callState === 'connected' && (
                    <button
                        onClick={playRemote}
                        className="absolute inset-x-0 mx-auto top-1/2 w-max z-40 bg-white text-slate-900 font-semibold text-sm px-6 py-3 rounded-full shadow-lg"
                    >
                        Tap to start {isVideo ? 'video' : 'audio'}
                    </button>
                )}

                <div className={`relative z-20 flex flex-col items-center flex-1 justify-center w-full max-w-md px-6 ${isVideo ? 'justify-end' : ''}`}>
                    
                    {/* Remote User Profile (Only for Audio or Loading Video) */}
                    {(!isVideo || callState === 'calling') && (
                        <div className="relative mb-8">
                            {incomingCallData.caller_image_url ? (
                                <img 
                                    src={incomingCallData.caller_image_url} 
                                    alt={incomingCallData.caller_username}
                                    className="w-32 h-32 rounded-full border-4 border-white object-cover shadow-[0_10px_40px_-10px_rgba(0,0,0,0.1)]"
                                />
                            ) : (
                                <div className="w-32 h-32 rounded-full bg-slate-900 flex items-center justify-center text-white text-4xl font-black border-4 border-white shadow-[0_10px_40px_-10px_rgba(0,0,0,0.1)]">
                                    {incomingCallData.caller_username.charAt(0).toUpperCase()}
                                </div>
                            )}
                            {/* Remote Mute Indicator */}
                            <AnimatePresence>
                                {isRemoteMuted && (
                                    <motion.div 
                                        initial={{ scale: 0 }}
                                        animate={{ scale: 1 }}
                                        exit={{ scale: 0 }}
                                        className="absolute -bottom-2 -right-2 bg-rose-500 w-10 h-10 rounded-full flex items-center justify-center border-4 border-white shadow-md"
                                    >
                                        <MicOff className="w-5 h-5 text-white" />
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>
                    )}

                    {(!isVideo || callState === 'calling') && (
                        <h2 className="text-3xl font-black text-slate-900 tracking-wider uppercase mb-2">
                            {incomingCallData.caller_username}
                        </h2>
                    )}
                    
                    <div className={isVideo && callState === 'connected'
                        ? `absolute top-4 left-4 z-30 flex items-center gap-2 bg-black/40 backdrop-blur-sm text-white text-xs font-medium px-3 py-1.5 rounded-full transition-opacity duration-300 ${controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'}`
                        : 'text-[15px] font-medium flex items-center gap-3 bg-white shadow-sm px-6 py-2.5 rounded-full border border-slate-200/80 mb-12 text-slate-600'}>
                        {isVideo && callState === 'connected' && (
                            <span className="text-white text-xs tracking-wider uppercase mr-1 font-semibold max-w-[40vw] truncate">{incomingCallData.caller_username}</span>
                        )}
                        <span className="relative flex h-3 w-3">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                            <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
                        </span>
                        {formattedDuration}
                        {isVideo && isRemoteMuted && <MicOff className="w-4 h-4 text-rose-500 ml-3 animate-pulse" />}
                    </div>

                    {/* Controls */}
                    {isVideo ? (
                        // Video: small round buttons floating on the picture, no big white panel
                        <div className={`absolute bottom-6 inset-x-0 z-30 flex items-center justify-center gap-5 transition-opacity duration-300 ${controlsVisible || callState !== 'connected' ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>
                            <button
                                onClick={() => { toggleMute(); showControls(); }}
                                aria-label={isMuted ? 'Unmute' : 'Mute'}
                                className={`w-12 h-12 rounded-full flex items-center justify-center backdrop-blur-sm transition-colors ${isMuted ? 'bg-white text-rose-500' : 'bg-black/40 text-white hover:bg-black/55'}`}
                            >
                                {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                            </button>
                            <button
                                onClick={endCall}
                                aria-label="End call"
                                className="w-14 h-14 rounded-full bg-rose-500 hover:bg-rose-600 text-white flex items-center justify-center shadow-lg transition-colors"
                            >
                                <PhoneOff className="w-6 h-6" />
                            </button>
                            {callState === 'connected' && (
                                <button
                                    onClick={() => { setFill(f => !f); showControls(); }}
                                    aria-label={fill ? 'Show whole video' : 'Fill the screen'}
                                    className="w-12 h-12 rounded-full flex items-center justify-center bg-black/40 text-white hover:bg-black/55 backdrop-blur-sm transition-colors"
                                >
                                    {fill ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
                                </button>
                            )}
                        </div>
                    ) : (
                        <div className="flex items-center justify-center gap-8 mt-8">
                            <button 
                                onClick={toggleMute}
                                className={`w-16 h-16 rounded-full flex items-center justify-center transition-all ${isMuted ? 'bg-rose-50 text-rose-500 border border-rose-200 shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200'}`}
                            >
                                {isMuted ? <MicOff className="w-7 h-7" /> : <Mic className="w-7 h-7" />}
                            </button>
                            
                            <button 
                                onClick={endCall}
                                className="w-20 h-20 rounded-full bg-rose-500 hover:bg-rose-600 text-white flex items-center justify-center shadow-md transition-all transform hover:scale-105"
                            >
                                <PhoneOff className="w-8 h-8" />
                            </button>
                        </div>
                    )}
                </div>
            </motion.div>
        </AnimatePresence>
    );
}
