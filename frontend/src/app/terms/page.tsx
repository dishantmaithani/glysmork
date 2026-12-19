"use client";

import Logo from '@/components/Logo';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export default function TermsOfService() {
    return (
        <div className="min-h-screen bg-white text-slate-700">
            <div className="max-w-3xl mx-auto px-6 py-12">
                <div className="flex items-center gap-4 mb-12">
                    <Link href="/" className="p-2 rounded-full hover:bg-slate-100 transition-colors">
                        <ArrowLeft className="w-5 h-5 text-slate-500" />
                    </Link>
                    <Logo size="md" />
                </div>

                <h1 className="text-4xl font-bold text-slate-900 mb-2">Terms of Service</h1>
                <p className="text-sm text-slate-400 mb-10 font-sans text-[13px] font-medium">Last updated: November 15, 2026</p>

                <div className="space-y-8 leading-relaxed text-sm text-slate-600">
                    <section>
                        <h2 className="text-xl font-semibold text-slate-900 mb-3">1. Acceptance of Terms</h2>
                        <p>By creating an account on Glysmork, you agree to these Terms of Service and our <Link href="/privacy" className="text-teal-700 hover:text-teal-700 underline">Privacy Policy</Link>. If you do not agree, do not use the platform.</p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold text-slate-900 mb-3">2. Description of Service</h2>
                        <p>Glysmork is a universal connection engine that uses artificial intelligence to analyze user profiles and match people based on intent queries. The platform enables users to find and connect with specific types of people for any purpose — conversations, mentorship, dating, networking, expertise-seeking, emotional support, or any other form of human connection. Certain features require a paid subscription.</p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold text-slate-900 mb-3">3. Account Requirements</h2>
                        <ul className="list-disc ml-6 space-y-2">
                            <li>You must be at least 18 years old to use Glysmork.</li>
                            <li>You must provide accurate information during the onboarding quiz. Deliberately providing false or misleading answers may result in account restrictions.</li>
                            <li>You are responsible for maintaining the security of your account credentials.</li>
                        </ul>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold text-slate-900 mb-3">4. Free Usage Limits &amp; Quotas</h2>
                        <p className="mb-3">Free accounts are subject to the following daily usage limits, which reset at midnight India time (IST):</p>
                        <ul className="list-disc ml-6 space-y-2">
                            <li><strong className="text-slate-800">Smart Search (AI/Intent-based Search):</strong> Up to 50 searches per day. This limit applies to all searches that involve calling an external AI/LLM service, including onboarding-profile-aware searches and AI chat analysis.</li>
                            <li><strong className="text-slate-800">Profile Match:</strong> Up to 4 matches per day based on your profile.</li>
                            <li><strong className="text-slate-800">Roulette Matching:</strong> Up to 50 matches per day.</li>
                            <li>Once a limit is reached, the feature will be unavailable until the daily quota resets, unless you upgrade to a subscription plan.</li>
                            <li>We may change these limits from time to time. The limits currently in effect are always shown on your dashboard.</li>
                        </ul>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold text-slate-900 mb-3">5. Subscription Plans &amp; Billing</h2>
                        <p className="mb-3">Glysmork offers the following paid subscription tiers, providing extended daily limits:</p>
                        <ul className="list-disc ml-6 space-y-2">
                            <li><strong className="text-slate-800">Subscribed tier limits:</strong> Up to 50 Smart Searches (LLM-based) per day; up to 100 Profile Matches per day; unlimited Roulette matches.</li>
                            <li>Subscriptions are available on a Weekly, Monthly, 3-Month, 6-Month, or Yearly basis. Yearly pricing provides the greatest cost benefit.</li>
                            <li>Subscriptions are activated immediately upon successful payment and extend your existing subscription if one is already active.</li>
                            <li>All payments are processed securely via Razorpay. Glysmork does not store your payment card details.</li>
                            <li><strong className="text-slate-800">Refund Policy:</strong> Subscriptions are non-refundable once activated. If you experience a billing issue, contact <a href="mailto:glysmork@gmail.com" className="text-teal-700 font-medium hover:underline">glysmork@gmail.com</a> within 7 days of purchase.</li>
                        </ul>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold text-slate-900 mb-3">6. AI Data Processing &amp; Profile Analysis</h2>
                        <p className="mb-3">By using Glysmork, you acknowledge and consent to the following AI-related data practices:</p>
                        <ul className="list-disc ml-6 space-y-2">
                            <li>Your onboarding responses are summarized and embedded into a vector representation using third-party LLM APIs (e.g., Google Gemini). This data is stored on our servers to enable matchmaking.</li>
                            <li>Your intent queries during searching may be sent to LLM APIs to compute semantic matches. We minimize such calls to control costs — this is also why daily AI search limits exist.</li>
                            <li>The onboarding quiz can only be re-taken twice per week to ensure genuine responses.</li>
                        </ul>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold text-slate-900 mb-3">7. Conversation Monitoring</h2>
                        <p>By using Glysmork, you consent to the following:</p>
                        <ul className="list-disc ml-6 mt-3 space-y-2">
                            <li>Messages deleted &quot;for everyone&quot; are hidden from view but may be retained for moderation if the conversation is reported.</li>
                            <li>Reported conversations are stored and accessible to our moderation team.</li>
                        </ul>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold text-slate-900 mb-3">8. Prohibited Conduct</h2>
                        <ul className="list-disc ml-6 space-y-2">
                            <li>Harassment, hate speech, threats, or abusive behavior towards other users.</li>
                            <li>Impersonation or creating misleading profiles.</li>
                            <li>Spamming, solicitation, or commercial use without authorization.</li>
                            <li>Exploiting the matching system by manipulating your profile data.</li>
                            <li>Attempting to circumvent daily usage limits through technical means (e.g., using multiple accounts).</li>
                            <li>Any illegal activity conducted through the platform.</li>
                        </ul>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold text-slate-900 mb-3">9. Reporting &amp; Moderation</h2>
                        <ul className="list-disc ml-6 space-y-2">
                            <li>Users can report other users for violations. All reports are reviewed by our moderation team.</li>
                            <li>Reported accounts are flagged and stored for review, including their message history.</li>
                            <li>Glysmork reserves the right to ban accounts or restrict features at our discretion.</li>
                        </ul>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold text-slate-900 mb-3">10. Limitation of Liability</h2>
                        <p className="mb-3">Glysmork provides connections based on AI analysis. We do not guarantee the suitability, safety, or behavior of any matched user. Interactions with other users are entirely at your own risk. Glysmork is not responsible for any consequences arising from connections made through the platform.</p>
                        <p>To the maximum extent permitted by law, Glysmork shall not be liable for any indirect, incidental, special, consequential, or punitive damages, including loss of profits, data, or goodwill, arising from your use of the service, unauthorized access to your account, or temporary/permanent server downtime.</p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold text-slate-900 mb-3">11. Service Availability &amp; Uptime</h2>
                        <ul className="list-disc ml-6 space-y-2">
                            <li>The service is provided on an &quot;as is&quot; and &quot;as available&quot; basis. We do not guarantee 100% uptime.</li>
                            <li>Glysmork may occasionally experience disruptions, maintenance periods, or server crashes.</li>
                            <li>We are not liable for any lost opportunities, connections, or revenue resulting from service unavailability.</li>
                            <li>Temporary downtime does not entitle users to refunds or extensions on their paid subscriptions or daily quotas.</li>
                        </ul>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold text-slate-900 mb-3">12. Changes to Terms</h2>
                        <p>We may update these Terms of Service at any time. Continued use of Glysmork after changes are posted constitutes acceptance of the updated terms.</p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold text-slate-900 mb-3">13. Contact</h2>
                        <p>For questions about these terms or billing, contact us at <a href="mailto:glysmork@gmail.com" className="text-teal-700 font-medium hover:underline">glysmork@gmail.com</a>.</p>
                    </section>
                </div>

                <div className="mt-16 pt-8 border-t border-slate-200 text-center">
                    <Link href="/privacy" className="text-teal-700 hover:text-teal-700 text-sm font-medium">Privacy Policy</Link>
                    <span className="text-slate-300 mx-3">•</span>
                    <Link href="/wallet" className="text-teal-700 hover:text-teal-700 text-sm font-medium">Subscription Plans</Link>
                    <span className="text-slate-300 mx-3">•</span>
                    <Link href="/" className="text-slate-500 hover:text-slate-700 text-sm font-medium">Back to Home</Link>
                </div>
            </div>
        </div>
    );
}
