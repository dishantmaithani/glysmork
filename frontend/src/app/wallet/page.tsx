"use client";

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { fetchApi } from '@/lib/api';
import { Sparkles, ShieldCheck, Zap } from 'lucide-react';
import Header from '@/components/Header';

interface Plan {
    id: number;
    name: string;
    price: number;
    duration_days: number;
}

// The plans (name and price) come from the server, so this page always shows exactly what
// will be charged. These are only the extra labels for the standard plans, and a label is
// used only while the server's price still matches.
const PLAN_NOTES: Record<number, { price: number; note?: string; best?: boolean }> = {
    6: { price: 9, note: 'For testing' },
    1: { price: 99 },
    2: { price: 299, note: '24% off' },
    3: { price: 699, note: '40% off' },
    4: { price: 1199, note: '50% off' },
    5: { price: 1999, note: '60% off', best: true },
};

// Checkout needs this public key. Without it no plan can be bought, so none is offered.
const PAY_KEY = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || '';

export default function WalletPage() {
    const router = useRouter();
    const [loading, setLoading] = useState(false);
    const [scriptLoaded, setScriptLoaded] = useState(false);
    const [plans, setPlans] = useState<Plan[] | null>(null); // null = still loading

    useEffect(() => {
        let alive = true;
        (async () => {
            try {
                const data = PAY_KEY ? await fetchApi('/wallet/plans/') : [];
                if (alive) setPlans(Array.isArray(data) ? data : []);
            } catch {
                if (alive) setPlans([]);
            }
        })();
        return () => { alive = false; };
    }, []);

    useEffect(() => {
        const script = document.createElement('script');
        script.src = 'https://checkout.razorpay.com/v1/checkout.js';
        script.onload = () => setScriptLoaded(true);
        document.body.appendChild(script);
        return () => { document.body.removeChild(script); };
    }, []);

    const handlePayment = async (type: 'subscription', itemId: number) => {
        if (!scriptLoaded) {
            alert('Payment gateway is still loading. Please try again in a second.');
            return;
        }

        setLoading(true);
        try {
            // 1. Create order on backend
            const orderRes = await fetchApi('/wallet/order/create/', {
                method: 'POST',
                body: JSON.stringify({ product_type: type, item_id: itemId })
            });

            if (!orderRes.order_id) {
                alert('Could not initialize transaction');
                setLoading(false);
                return;
            }

            // 2. Open Razorpay Checkouot
            const options = {
                key: PAY_KEY,
                amount: orderRes.amount,
                currency: orderRes.currency,
                name: "Glysmork AI",
                description: "Premium Subscription",
                order_id: orderRes.order_id,
                handler: async function (response: any) {
                    try {
                        await fetchApi('/wallet/order/verify/', {
                            method: 'POST',
                            body: JSON.stringify({
                                razorpay_order_id: response.razorpay_order_id,
                                razorpay_payment_id: response.razorpay_payment_id,
                                razorpay_signature: response.razorpay_signature,
                                product_type: 'subscription',
                                item_id: itemId
                            })
                        });
                        router.push('/pricing/success');
                    } catch (e) {
                        alert("Verification failed. Please contact support.");
                    }
                },
                prefill: {
                    name: "Glysmork User",
                },
                theme: {
                    color: "#0f766e"
                }
            };

            const rzp = new (window as any).Razorpay(options);
            rzp.on('payment.failed', function (response: any) {
                alert("Payment Failed: " + response.error.description);
            });
            rzp.open();
            
        } catch (error) {
            console.error("Payment error:", error);
            alert("An error occurred during payment setup.");
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="min-h-screen bg-glysmork text-slate-900 selection:bg-teal-600/20">
            <Header />
            <div className="max-w-4xl mx-auto pt-24 pb-24 px-4 sm:px-6">

                {/* Header */}
                <div className="text-center mb-10 rise">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white border border-mint-300 text-teal-800 text-xs font-medium mb-5">
                        <Sparkles className="w-3.5 h-3.5" />
                        Glysmork Pro
                    </div>
                    <h1 className="text-3xl sm:text-5xl font-semibold tracking-tight">
                        Meet more of the <span className="marker-peach text-teal-900">right people</span>
                    </h1>
                    <p className="text-slate-600 max-w-xl mx-auto mt-4 text-base sm:text-lg leading-relaxed">
                        Everyone gets 50 Smart Searches and 50 Roulette matches a day, refreshed every midnight. A plan gives unlimited Roulette and raises your Profile matches from 4 to 100 a day.
                    </p>
                </div>

                {/* Subscriptions */}
                <section className="fade-up fade-up-1">
                    {plans === null ? (
                        <div className="flex justify-center items-center h-40">
                            <div className="w-8 h-8 border-2 border-sand-300 border-t-teal-700 rounded-full animate-spin" aria-label="Loading plans"></div>
                        </div>
                    ) : plans.length === 0 ? (
                        <div className="bg-white border border-dashed border-sand-300 rounded-3xl px-6 py-12 text-center max-w-md mx-auto">
                            <h2 className="font-semibold text-lg">Plans aren&apos;t available right now</h2>
                            <p className="text-sm text-slate-600 mt-1">Try again in a little while.</p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                            {plans.map((plan) => {
                                const extra = PLAN_NOTES[plan.id]?.price === plan.price ? PLAN_NOTES[plan.id] : undefined;
                                const best = !!extra?.best;
                                return (
                                    <div
                                        key={plan.id}
                                        className={`lift relative flex flex-col p-5 sm:p-6 rounded-3xl border bg-white ${best ? 'border-coral-700 shadow-[0_18px_40px_-24px_rgba(204,75,36,0.5)]' : 'border-sand-200'}`}
                                    >
                                        {best && (
                                            <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-coral-700 px-3 py-1 rounded-full text-[11px] font-semibold text-white flex items-center gap-1 w-max">
                                                <Sparkles className="w-3 h-3" /> Best value
                                            </div>
                                        )}
                                        <h2 className="text-sm font-semibold text-slate-600">{plan.name}</h2>
                                        <div className="mt-2 flex items-baseline gap-1">
                                            <span className="text-3xl font-semibold tracking-tight">₹{plan.price}</span>
                                        </div>
                                        <div className="text-xs font-medium text-teal-700 mt-1 mb-5 min-h-4">
                                            {extra?.note || `${plan.duration_days} ${plan.duration_days === 1 ? 'day' : 'days'}`}
                                        </div>

                                        <button
                                            onClick={() => handlePayment('subscription', plan.id)}
                                            disabled={loading}
                                            className={`mt-auto py-3 rounded-xl font-semibold text-sm transition-colors active:scale-[0.98] disabled:opacity-50 ${best ? 'bg-coral-700 text-white hover:bg-coral-800' : 'bg-teal-900 text-white hover:bg-teal-800'}`}
                                        >
                                            Choose plan
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    <div className="mt-10 flex flex-wrap justify-center gap-x-8 gap-y-3 text-slate-600 text-sm">
                        <div className="flex items-center gap-2">
                            <ShieldCheck className="w-4 h-4 text-teal-700" />
                            Secure payment by Razorpay
                        </div>
                        <div className="flex items-center gap-2">
                            <Zap className="w-4 h-4 text-teal-700" />
                            Starts right after payment
                        </div>
                        <div className="flex items-center gap-2">
                            No auto-renewal · <a href="/refund" className="underline hover:text-slate-900">Refund policy</a>
                        </div>
                    </div>
                </section>
            </div>
        </div>
    );
}
