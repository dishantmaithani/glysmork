"use client";

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { fetchApi } from '@/lib/api';
import Script from 'next/script';
import { 
    Check, 
    Zap, 
    ShieldCheck, 
    Crown, 
    Sparkles, 
    ChevronLeft,
    Clock,
    Calendar
} from 'lucide-react';
import Logo from '@/components/Logo';

interface Plan {
    id: number;
    name: string;
    price: number;
    duration_days: number;
    features: string[];
}

// Checkout needs this public key. Without it no plan can be bought, so none is offered.
const PAY_KEY = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || '';

declare global {
  interface Window {
    Razorpay: any;
  }
}

export default function PricingPage() {
    const router = useRouter();
    const [isLoading, setIsLoading] = useState<number | null>(null);
    const [plans, setPlans] = useState<Plan[]>([]);
    const [isFetching, setIsFetching] = useState(true);

    useEffect(() => {
        const loadPlans = async () => {
            try {
                const data = PAY_KEY ? await fetchApi('/wallet/plans/') : [];
                setPlans(Array.isArray(data) ? data : []);
            } catch (error) {
                console.error("Failed to load plans:", error);
            } finally {
                setIsFetching(false);
            }
        };
        loadPlans();
    }, []);

    const handleSubscribe = async (plan: Plan) => {
        setIsLoading(plan.id);
        try {
            // 1. Create Order on Backend
            const orderData = await fetchApi('/wallet/order/create/', {
                method: 'POST',
                body: JSON.stringify({
                    product_type: 'subscription',
                    item_id: plan.id 
                })
            });

            // 2. Open Razorpay Modal
            const options = {
                key: PAY_KEY,
                amount: orderData.amount,
                currency: orderData.currency,
                name: "Glysmork",
                description: `Upgrade to ${plan.name} Plan`,
                order_id: orderData.order_id,
                handler: async function (response: any) {
                    // 3. Verify Payment on Backend
                    try {
                        setIsLoading(plan.id);
                        await fetchApi('/wallet/order/verify/', {
                            method: 'POST',
                            body: JSON.stringify({
                                razorpay_order_id: response.razorpay_order_id,
                                razorpay_payment_id: response.razorpay_payment_id,
                                razorpay_signature: response.razorpay_signature,
                                item_id: plan.id
                            })
                        });
                        router.push('/pricing/success');
                    } catch (err) {
                        console.error("Verification failed:", err);
                        alert("Payment verification failed. Please contact support.");
                    } finally {
                        setIsLoading(null);
                    }
                },
                prefill: {
                    name: localStorage.getItem('user') ? JSON.parse(localStorage.getItem('user')!).username : "",
                    email: localStorage.getItem('user') ? JSON.parse(localStorage.getItem('user')!).email : "",
                },
                theme: {
                    color: "#0f766e",
                },
            };

            const rzp = new window.Razorpay(options);
            rzp.on('payment.failed', function (response: any) {
                alert(`Payment failed: ${response.error.description}`);
            });
            rzp.open();

        } catch (error) {
            console.error("Subscription Error:", error);
            alert("Failed to initiate payment. Please ensure you are logged in.");
        } finally {
            setIsLoading(null);
        }
    };

    const getIcon = (name: string) => {
        if (name.toLowerCase().includes('weekly')) return <Clock className="w-6 h-6" />;
        if (name.toLowerCase().includes('monthly')) return <Calendar className="w-6 h-6" />;
        return <Crown className="w-6 h-6" />;
    };

    // Each plan card gets one of three soft tiles from the palette
    const getTile = (idx: number) => {
        const tiles = [
            'bg-mint-200 text-teal-800',
            'bg-peach-200 text-coral-800',
            'bg-amber-100 text-amber-800',
        ];
        return tiles[idx % tiles.length];
    };

    return (
        <div className="min-h-screen bg-glysmork text-slate-900 selection:bg-teal-600/20 font-sans overflow-x-hidden">
            <Script src="https://checkout.razorpay.com/v1/checkout.js" />

            {/* Navigation */}
            <nav className="relative z-50 flex items-center justify-between px-4 sm:px-6 h-16 max-w-6xl mx-auto">
                <button
                    onClick={() => router.back()}
                    className="flex items-center gap-1 text-slate-600 hover:text-slate-900 transition-colors group w-24"
                >
                    <ChevronLeft className="w-5 h-5 group-hover:-translate-x-0.5 transition-transform" />
                    <span className="text-sm font-medium">Back</span>
                </button>
                <Logo />
                <div className="w-24" /> {/* Spacer */}
            </nav>

            <main className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14 flex flex-col items-center">
                {/* Header */}
                <div className="text-center mb-12 rise">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white border border-mint-300 text-teal-800 text-xs font-medium mb-5">
                        <Sparkles className="w-3.5 h-3.5" />
                        Glysmork Pro
                    </div>
                    <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight">
                        Meet more of the <span className="marker-peach text-teal-900">right people</span>
                    </h1>
                    <p className="max-w-xl mx-auto text-slate-600 text-lg leading-relaxed mt-4">
                        Everyone gets 50 Smart Searches and 50 Roulette matches a day, refreshed every midnight. A plan gives unlimited Roulette and raises your Profile matches from 4 to 100 a day.
                    </p>
                </div>

                {/* Plans Grid */}
                {isFetching ? (
                    <div className="flex justify-center items-center h-64">
                        <div className="w-8 h-8 border-2 border-sand-300 border-t-teal-700 rounded-full animate-spin" aria-label="Loading plans"></div>
                    </div>
                ) : plans.length === 0 ? (
                    <div className="bg-white border border-dashed border-sand-300 rounded-3xl px-6 py-12 text-center max-w-md w-full">
                        <h2 className="font-semibold text-lg">Plans aren&apos;t available right now</h2>
                        <p className="text-sm text-slate-600 mt-1">Try again in a little while.</p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 w-full">
                        {plans.map((plan, idx) => (
                            <div
                                key={plan.id}
                                className={`lift fade-up relative bg-white border rounded-3xl p-6 md:p-8 flex flex-col h-full ${idx === 1 ? 'border-coral-700 shadow-[0_18px_40px_-24px_rgba(204,75,36,0.5)]' : 'border-sand-200'}`}
                            >
                                {idx === 1 && (
                                    <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-coral-700 text-white text-[11px] font-semibold px-3 py-1 rounded-full whitespace-nowrap">
                                        Recommended
                                    </div>
                                )}

                                <div className="space-y-5 flex-grow">
                                    <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${getTile(idx)}`}>
                                        {getIcon(plan.name)}
                                    </div>

                                    <div>
                                        <h3 className="text-xl font-semibold">{plan.name}</h3>
                                        <div className="flex items-baseline gap-2 mt-2">
                                            <span className="text-4xl font-semibold tracking-tight">₹{plan.price}</span>
                                            <span className="text-slate-500 text-sm">/ {plan.duration_days} days</span>
                                        </div>
                                    </div>

                                    <div className="h-px bg-sand-200 w-full" />

                                    <ul className="space-y-3">
                                        {plan.features.map((feature, i) => (
                                            <li key={i} className="flex items-start gap-3 text-sm text-slate-700">
                                                <span className="shrink-0 w-5 h-5 mt-0.5 rounded-full bg-mint-200 flex items-center justify-center">
                                                    <Check className="w-3 h-3 text-teal-800" />
                                                </span>
                                                {feature}
                                            </li>
                                        ))}
                                    </ul>
                                </div>

                                <div className="mt-8">
                                    <button
                                        onClick={() => handleSubscribe(plan)}
                                        disabled={isLoading !== null}
                                        className={`w-full py-3.5 rounded-2xl font-semibold text-sm transition-colors ${
                                            idx === 1
                                            ? 'bg-coral-700 text-white hover:bg-coral-800'
                                            : 'bg-teal-900 text-white hover:bg-teal-800'
                                        } disabled:opacity-50 disabled:cursor-not-allowed`}
                                    >
                                        {isLoading === plan.id ? 'Connecting…' : 'Choose plan'}
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                {/* Trust Badges */}
                <div className="mt-12 flex flex-wrap justify-center gap-x-8 gap-y-3 text-slate-600 text-sm">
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
            </main>
        </div>
    );
}
