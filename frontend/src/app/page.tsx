"use client";

import { useEffect } from 'react';
import { Search, Brain, MessageSquare, ArrowRight, Network, Video } from 'lucide-react';
import Link from 'next/link';
import AnimatedPlaceholder from '@/components/AnimatedPlaceholder';

const EXAMPLES = [
  'a Python developer who loves chess',
  'a co-founder for a fintech idea',
  'someone to practise English with',
  'a designer to build an app with',
];

const IDEAS = ['🚀 Co-founders', '🎨 Designers', '💻 Developers', '📚 Study buddies', '🗣️ Language partners', '🏃 Fitness partners', '🎵 Musicians', '🎮 Gamers'];

const STEPS = [
  {
    icon: Search,
    tile: 'bg-mint-200 text-teal-800',
    num: 'text-mint-300',
    title: 'Describe who you need',
    text: 'In your own words, like “a designer to build an app with” or “someone to practise English with”.',
  },
  {
    icon: Brain,
    tile: 'bg-peach-200 text-coral-800',
    num: 'text-peach-300',
    title: 'We match by meaning',
    text: 'Your words are compared with each person’s interests and skills, not just keywords.',
  },
  {
    icon: MessageSquare,
    tile: 'bg-amber-100 text-amber-800',
    num: 'text-amber-200',
    title: 'Chat or call right away',
    text: 'Send a message or start a voice or video call with the people you find.',
  },
];

const PREVIEW = [
  { initials: 'BD', avatar: 'bg-teal-700 text-white', why: 'Backend developer, plays chess on weekends', tag: 'Python · system design', match: 'Strong match', tone: 'text-teal-800 bg-mint-100' },
  { initials: 'ML', avatar: 'bg-peach-200 text-coral-900', why: 'ML researcher, into chess and astronomy', tag: 'Machine learning · chess', match: 'Good match', tone: 'text-coral-800 bg-peach-100' },
  { initials: 'JS', avatar: 'bg-amber-200 text-amber-900', why: 'JavaScript developer, learning Python', tag: 'Web development', match: 'Partial match', tone: 'text-slate-600 bg-sand-100' },
];

export default function Home() {
  // Signed-in people go straight to their dashboard
  useEffect(() => {
    if (localStorage.getItem('user')) window.location.replace('/dashboard');
  }, []);

  return (
    <main className="min-h-screen w-full font-sans text-slate-900 bg-glysmork selection:bg-teal-600/20">

      {/* Navbar */}
      <nav className="flex justify-between items-center h-16 px-4 sm:px-6 max-w-6xl mx-auto">
        <Link href="/" className="flex items-center gap-2 text-[20px] font-bold tracking-tight text-slate-900">
          <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-teal-500 to-teal-700 flex items-center justify-center shadow-sm">
            <Network className="w-4 h-4 text-white" />
          </span>
          Glysmork
        </Link>
        <div className="flex items-center gap-1 sm:gap-2">
          <Link href="/pricing" className="hidden sm:block text-sm font-medium text-slate-700 hover:text-slate-900 px-3 py-2">
            Pricing
          </Link>
          <Link href="/login" className="text-sm font-medium text-slate-700 hover:text-slate-900 px-3 py-2">
            Sign in
          </Link>
          <Link href="/signup" className="text-sm font-semibold px-4 py-2 rounded-full bg-teal-900 text-white hover:bg-teal-800 transition-colors">
            Get started
          </Link>
        </div>
      </nav>

      {/* Hero */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-10 sm:pt-16 pb-14 grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-14 items-center">
        <div className="rise">
          <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-teal-800 bg-white border border-mint-300 rounded-full px-3 py-1 mb-6">
            <span className="w-2 h-2 rounded-full bg-green-500" />
            Now in early access · join the first members
          </span>
          <h1 className="text-[44px] sm:text-6xl leading-[1.06] font-semibold tracking-tight text-slate-900 mb-5">
            Find exactly<br /><span className="marker-peach text-teal-900">who you need.</span>
          </h1>
          <p className="text-lg text-slate-600 mb-8 max-w-md leading-relaxed">
            Type who you want to meet, and Glysmork finds people who match, so you can start talking straight away.
          </p>
          <div className="flex flex-col sm:flex-row gap-3">
            <Link href="/signup" className="px-7 py-3.5 rounded-full text-white font-semibold flex items-center justify-center gap-2 bg-coral-700 hover:bg-coral-800 active:scale-[0.98] transition shadow-lg shadow-coral-700/25">
              Join for free <ArrowRight className="w-4 h-4" />
            </Link>
            <Link href="/login" className="px-7 py-3.5 rounded-full bg-white border border-sand-300 text-slate-800 font-semibold flex items-center justify-center hover:border-teal-700 transition-colors">
              Sign in
            </Link>
          </div>
        </div>

        {/* Product preview: what a search looks like */}
        <div className="fade-up fade-up-2">
          <div className="hero-glysmork relative overflow-hidden rounded-3xl p-5 sm:p-6" aria-label="Example search">
            <div aria-hidden className="pointer-events-none absolute -right-14 -top-20 w-60 h-60 rounded-full bg-white/30" />
            <div aria-hidden className="pointer-events-none absolute -left-16 -bottom-24 w-56 h-56 rounded-full border-[20px] border-peach-400/25" />
            <div className="relative">
              <div className="text-xs font-medium text-teal-800 mb-2">Try a search like…</div>
              <div className="flex items-center gap-2 bg-white rounded-2xl px-4 mb-4 h-[52px] shadow-sm">
                <Search className="w-4 h-4 text-teal-600 shrink-0" />
                <AnimatedPlaceholder examples={EXAMPLES} active className="min-w-0 flex-1 text-slate-800" />
              </div>
              <div className="flex flex-col gap-2.5">
                {PREVIEW.map((r, i) => (
                  <div key={i} className={`fade-up fade-up-${i + 1} flex items-center gap-3 p-3 rounded-2xl bg-white`}>
                    <div className={`w-10 h-10 rounded-full ${r.avatar} text-xs font-semibold flex items-center justify-center shrink-0`}>
                      {r.initials}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-slate-800 leading-snug">{r.why}</div>
                      <div className="text-xs text-slate-500 truncate">{r.tag}</div>
                    </div>
                    <span className={`text-[11px] font-semibold rounded-full px-2 py-0.5 shrink-0 ${r.tone}`}>{r.match}</span>
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-2 mt-4 text-teal-800 text-xs font-medium">
                <MessageSquare className="w-3.5 h-3.5" /> Chat
                <span className="text-teal-900/30">·</span>
                <Video className="w-3.5 h-3.5" /> Video call
                <span className="text-teal-900/30">·</span>
                in one tap
              </div>
            </div>
          </div>
          <p className="text-[11px] text-slate-600 mt-2 text-center">Illustration of how results look.</p>
        </div>
      </section>

      {/* Who you can find */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-14">
        <h2 className="text-sm font-semibold text-slate-600 mb-3">Find people like</h2>
        <div className="flex flex-wrap gap-2">
          {IDEAS.map(i => (
            <span key={i} className="text-sm bg-white border border-sand-200 rounded-full px-3.5 py-1.5 text-slate-700">{i}</span>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-16">
        <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight mb-6">How it works</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {STEPS.map(({ icon: Icon, tile, num, title, text }, i) => (
            <div key={title} className="lift bg-white border border-sand-200 rounded-3xl p-5 md:p-6 flex md:block gap-4 items-start">
              <div className="flex items-center justify-between md:mb-5 shrink-0">
                <div className={`w-11 h-11 rounded-2xl ${tile} flex items-center justify-center`}>
                  <Icon className="w-5 h-5" />
                </div>
                <span aria-hidden className={`hidden md:block text-4xl font-semibold ${num}`}>{i + 1}</span>
              </div>
              <div>
                <h3 className="font-semibold text-slate-900 text-lg mb-1">{title}</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{text}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Closing call to action */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-20">
        <div className="relative overflow-hidden bg-teal-900 rounded-3xl px-6 py-10 sm:px-12 sm:py-14 text-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-6">
          <div aria-hidden className="pointer-events-none absolute -right-10 -top-24 w-72 h-72 rounded-full bg-teal-800" />
          <div aria-hidden className="pointer-events-none absolute right-40 -bottom-28 w-56 h-56 rounded-full border-[20px] border-peach-400/30 hidden sm:block" />
          <div className="relative">
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">Your next collaborator is one search away.</h2>
            <p className="text-mint-200 mt-2">Free to join.</p>
          </div>
          <Link href="/signup" className="relative shrink-0 px-7 py-3.5 rounded-full bg-peach-400 text-[#3a1408] font-semibold flex items-center justify-center gap-2 hover:bg-peach-300 transition-colors">
            Get started <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </section>
    </main>
  );
}
