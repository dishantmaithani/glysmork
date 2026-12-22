import type { Metadata } from 'next';
import Link from 'next/link';
import LegalPage, { Section, B, Mail } from '@/components/LegalPage';
import { LEGAL, operator } from '@/lib/legal';

export const metadata: Metadata = { title: 'Contact Us — Glysmork' };

const a = 'text-teal-700 font-medium hover:underline';

export default function Contact() {
    return (
        <LegalPage title="Contact Us">
            <Section title="Who runs Glysmork">
                <p>
                    <B>{operator()}</B>
                    {LEGAL.address && <><br />{LEGAL.address}</>}
                </p>
            </Section>

            <Section title="Help and billing">
                <p>Email <Mail to={LEGAL.supportEmail} />. We usually reply within 2 working days. For a payment, include your username and the Razorpay payment ID.</p>
                {LEGAL.phone && <p>Phone: {LEGAL.phone}</p>}
            </Section>

            <Section title="Your personal data">
                <p>To get a copy of your data, correct it or delete it, email <Mail to={LEGAL.privacyEmail} /> from your account&apos;s email address, or delete your account yourself from <Link href="/profile" className={a}>your profile</Link>.</p>
            </Section>

            <Section title="Complaints and reporting a member">
                <p>Use <B>Report</B> in the chat menu, or contact our <Link href="/grievance" className={a}>Grievance Officer</Link> at <Mail to={LEGAL.grievanceEmail} />.</p>
            </Section>

            <Section title="Police and government requests">
                <p>Law enforcement and government agencies can send lawful requests to <Mail to={LEGAL.grievanceEmail} />.</p>
            </Section>
        </LegalPage>
    );
}
