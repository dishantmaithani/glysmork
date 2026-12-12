"use client";

import { useEffect } from 'react';
import { Search, Brain, MessageSquare, ArrowRight, Network } from 'lucide-react';
import Link from 'next/link';

const STEPS = [
  {
    icon: Search,
    color: 'text-sky-600 bg-sky-50',
    title: 'Describe who you need',
    text: 'In your own words, like “a designer to build an app with” or “someone to practise English with”.',
  },
  {
    icon: Brain,
    color: 'text-violet-600 bg-violet-50',
    title: 'We match by meaning',
    text: 'Your words are compared with each person’s interests and skills, not just keywords.',
  },
  {
    icon: MessageSquare,
    color: 'text-emerald-600 bg-emerald-50',
    title: 'Chat or call right away',
    text: 'Send a message or start a voice or video call with the people you find.',
  },
];

export default function Home() {
  // Signed-in people go straight to their dashboard
  useEffect(() => {
    if (localStorage.getItem('user')) window.location.replace('/dashboard');
  }, []);

  return (
    <main className="min-h-screen w-full font-sans text-slate-900 bg-[#f6f7f5]">

      {/* Navbar */}
      <nav className="flex justify-between items-center h-16 px-4 sm:px-6 max-w-6xl mx-auto">
        <Link href="/" className="flex items-center gap-2 text-[20px] font-bold tracking-tight text-slate-900">
          Glysmork
          <Network className="w-4 h-4 text-slate-400" />
        </Link>
        <div className="flex items-center gap-1 sm:gap-2">
          <Link href="/pricing" className="hidden sm:block text-sm font-medium text-slate-600 hover:text-slate-900 px-3 py-2">
            Pricing
          </Link>
          <Link href="/login" className="text-sm font-medium text-slate-600 hover:text-slate-900 px-3 py-2">
            Sign in
          </Link>
          <Link href="/signup" className="text-sm font-semibold px-4 py-2 rounded-full bg-slate-900 text-white hover:bg-slate-800 transition-colors">
            Get started
          </Link>
        </div>
      </nav>

      {/* Hero */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-12 sm:pt-20 pb-16 grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
        <div>
          <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-slate-600 bg-white border border-slate-200 rounded-full px-3 py-1 mb-6">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            Now in early access
          </span>
          <h1 className="text-[44px] sm:text-6xl leading-[1.05] font-semibold tracking-tight text-slate-900 mb-5">
            Find exactly<br />who you need.
          </h1>
          <p className="text-lg text-slate-600 mb-8 max-w-md leading-relaxed">
            Type who you want to meet, and Glysmork finds people who match, so you can talk to them straight away.
          </p>
          <div className="flex flex-col sm:flex-row gap-3">
            <Link href="/signup" className="px-7 py-3.5 rounded-full bg-slate-900 text-white font-semibold flex items-center justify-center gap-2 hover:bg-slate-800 transition-colors">
              Join for free <ArrowRight className="w-4 h-4" />
            </Link>
            <Link href="/login" className="px-7 py-3.5 rounded-full bg-white border border-slate-200 text-slate-800 font-semibold flex items-center justify-center hover:border-slate-400 transition-colors">
              Sign in
            </Link>
          </div>
        </div>

        {/* Product preview: what a search looks like */}
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5 sm:p-6" aria-label="Example search">
          <div className="text-xs font-medium text-slate-400 mb-2">Example search</div>
          <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 mb-5">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <span className="text-slate-800">Python developer who loves chess</span>
          </div>
          <div className="flex flex-col gap-3">
            {[
              { tag: 'Python · system design', match: 'Strong match', why: 'Backend developer, plays chess on weekends' },
              { tag: 'Machine learning · chess', match: 'Good match', why: 'ML researcher, into chess and astronomy' },
              { tag: 'Web development', match: 'Partial match', why: 'JavaScript developer, learning Python' },
            ].map((r, i) => (
              <div key={i} className="flex items-center gap-3 p-3 rounded-xl border border-slate-100">
                <div className="w-10 h-10 rounded-full bg-slate-100 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-slate-800 leading-snug">{r.why}</div>
                  <div className="text-xs text-slate-500 truncate">{r.tag}</div>
                </div>
                <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 rounded-full px-2 py-0.5 shrink-0">{r.match}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-20">
        <h2 className="text-2xl font-semibold tracking-tight mb-6">How it works</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {STEPS.map(({ icon: Icon, color, title, text }) => (
            <div key={title} className="bg-white border border-slate-200 rounded-2xl p-6">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-4 ${color}`}>
                <Icon className="w-5 h-5" />
              </div>
              <h3 className="font-semibold text-slate-900 mb-1">{title}</h3>
              <p className="text-sm text-slate-500 leading-relaxed">{text}</p>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
