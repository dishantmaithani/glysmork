"use client";

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { fetchApi } from '@/lib/api';
import { Sparkles, ShieldCheck, Zap } from 'lucide-react';
import Header from '@/components/Header';

const PLANS = [
    { id: 6, name: '1 Day Test', duration: 1, price: 9, discount: 'For Testing' },
    { id: 1, name: 'Weekly', duration: 7, price: 99, discount: '' },
    { id: 2, name: 'Monthly', duration: 30, price: 299, discount: '24% off' },
    { id: 3, name: '3 Months', duration: 90, price: 699, discount: '40% off' },
    { id: 4, name: '6 Months', duration: 180, price: 1199, discount: '50% off' },
    { id: 5, name: 'Yearly', duration: 365, price: 1999, discount: '60% off', recommended: true },
];



export default function WalletPage() {
    const router = useRouter();
    const [loading, setLoading] = useState(false);
    const [scriptLoaded, setScriptLoaded] = useState(false);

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
                key: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || "", // Will use Vercel env var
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
                        Everyone gets 50 Smart Searches a day and unlimited Roulette matches. A plan raises your Profile matches from 4 to 100 a day.
                    </p>
                </div>

                {/* Subscriptions */}
                <section className="fade-up fade-up-1">
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                        {PLANS.map((plan) => (
                            <div
                                key={plan.id}
                                className={`lift relative flex flex-col p-5 sm:p-6 rounded-3xl border bg-white ${plan.recommended ? 'border-coral-700 shadow-[0_18px_40px_-24px_rgba(204,75,36,0.5)]' : 'border-sand-200'}`}
                            >
                                {plan.recommended && (
                                    <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-coral-700 px-3 py-1 rounded-full text-[11px] font-semibold text-white flex items-center gap-1 w-max">
                                        <Sparkles className="w-3 h-3" /> Best value
                                    </div>
                                )}
                                <h2 className="text-sm font-semibold text-slate-600">{plan.name}</h2>
                                <div className="mt-2 flex items-baseline gap-1">
                                    <span className="text-3xl font-semibold tracking-tight">₹{plan.price}</span>
                                </div>
                                <div className="text-xs font-medium text-teal-700 mt-1 mb-5 min-h-4">
                                    {plan.discount}
                                </div>

                                <button
                                    onClick={() => handlePayment('subscription', plan.id)}
                                    disabled={loading}
                                    className={`mt-auto py-3 rounded-xl font-semibold text-sm transition-colors active:scale-[0.98] disabled:opacity-50 ${plan.recommended ? 'bg-coral-700 text-white hover:bg-coral-800' : 'bg-teal-900 text-white hover:bg-teal-800'}`}
                                >
                                    Choose plan
                                </button>
                            </div>
                        ))}
                    </div>

                    <div className="mt-10 flex flex-wrap justify-center gap-x-8 gap-y-3 text-slate-600 text-sm">
                        <div className="flex items-center gap-2">
                            <ShieldCheck className="w-4 h-4 text-teal-700" />
                            Secure payment by Razorpay
                        </div>
                        <div className="flex items-center gap-2">
                            <Zap className="w-4 h-4 text-teal-700" />
                            Starts right after payment
                        </div>
                    </div>
                </section>
            </div>
        </div>
    );
}
