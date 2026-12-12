"use client";

import { useRouter } from 'next/navigation';
import { XCircle, ArrowLeft } from 'lucide-react';
import Logo from '@/components/Logo';

export default function PricingCancel() {
    const router = useRouter();

    return (
        <div className="min-h-screen bg-glysmork text-slate-900 flex flex-col items-center justify-center p-6 text-center font-sans">
            <div className="rise space-y-6 max-w-sm w-full">
                <div className="flex justify-center">
                    <Logo />
                </div>

                <div className="bg-white border border-sand-200 rounded-3xl p-8 sm:p-10">
                    <div className="inline-flex items-center justify-center w-16 h-16 bg-peach-200 rounded-full mb-5">
                        <XCircle className="w-8 h-8 text-coral-800" />
                    </div>

                    <h1 className="text-2xl font-semibold tracking-tight mb-2">Payment cancelled</h1>
                    <p className="text-slate-600 text-sm">
                        You haven&apos;t been charged. You can pick a plan whenever you&apos;re ready.
                    </p>

                    <button
                        onClick={() => router.push('/pricing')}
                        className="mt-8 w-full py-3.5 bg-teal-900 text-white rounded-2xl font-semibold text-sm hover:bg-teal-800 transition-colors"
                    >
                        See plans again
                    </button>
                </div>

                <button
                    onClick={() => router.push('/dashboard')}
                    className="inline-flex items-center justify-center gap-2 text-sm text-slate-600 font-medium hover:text-slate-900 transition-colors"
                >
                    <ArrowLeft className="w-4 h-4" />
                    Back to search
                </button>
            </div>
        </div>
    );
}
