"use client";

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle, Rocket } from 'lucide-react';
import Logo from '@/components/Logo';

export default function PricingSuccess() {
    const router = useRouter();

    useEffect(() => {
        // We could verify the session here with the backend if we wanted to show more details
        // but the webhook will handle the activation.
        const timer = setTimeout(() => {
            router.push('/dashboard');
        }, 5000);
        return () => clearTimeout(timer);
    }, [router]);

    return (
        <div className="min-h-screen bg-glysmork text-slate-900 flex flex-col items-center justify-center p-6 text-center font-sans">
            <div className="rise space-y-6 max-w-md w-full">
                <div className="flex justify-center">
                    <Logo />
                </div>

                <div className="bg-white border border-sand-200 rounded-3xl p-8 sm:p-10 shadow-[0_18px_40px_-26px_rgba(19,78,74,0.5)]">
                    <div className="inline-flex items-center justify-center w-16 h-16 bg-mint-200 rounded-full mb-5">
                        <CheckCircle className="w-8 h-8 text-teal-800" />
                    </div>

                    <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight mb-2">Payment received</h1>
                    <p className="text-slate-600">
                        Your plan is on. Thanks for supporting Glysmork.
                    </p>

                    <div className="mt-8 py-3 bg-mint-100 rounded-2xl flex items-center justify-center gap-2 text-teal-800">
                        <Rocket className="w-4 h-4" />
                        <span className="text-sm font-semibold">Pro features are now active</span>
                    </div>

                    <p className="mt-8 text-xs text-slate-500">
                        Taking you back to search in a few seconds…
                    </p>
                </div>

                <button
                    onClick={() => router.push('/dashboard')}
                    className="text-sm text-teal-700 font-semibold hover:text-teal-800 transition-colors"
                >
                    Go back now
                </button>
            </div>
        </div>
    );
}
