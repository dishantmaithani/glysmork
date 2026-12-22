import type { Metadata } from 'next';
import Link from 'next/link';
import LegalPage, { Section, List, B, Mail } from '@/components/LegalPage';
import { LEGAL, operator, operatorWithAddress } from '@/lib/legal';

export const metadata: Metadata = { title: 'Terms of Service — Glysmork' };

const a = 'text-teal-700 font-medium hover:underline';

export default function TermsOfService() {
    return (
        <LegalPage
            title="Terms of Service"
            intro={<p>These Terms are an agreement between you and {operator() === 'Glysmork' ? 'Glysmork' : operatorWithAddress()} (&quot;Glysmork&quot;, &quot;we&quot;, &quot;us&quot;). They apply to the website {LEGAL.siteUrl} and any Glysmork app. Please read them with our <Link href="/privacy" className={a}>Privacy Policy</Link>, <Link href="/community-guidelines" className={a}>Community Guidelines</Link> and <Link href="/refund" className={a}>Refund &amp; Cancellation Policy</Link>, which form part of these Terms.</p>}
        >
            <Section title="1. Accepting these Terms">
                <p>By creating an account or using Glysmork you agree to these Terms. If you do not agree, please do not use Glysmork.</p>
            </Section>

            <Section title="2. What Glysmork is">
                <p>Glysmork helps you find and talk to people for conversation, friendship, shared interests, advice and networking. You describe who you want to meet, and our AI suggests members to chat or call with. Glysmork is an intermediary under the Information Technology Act, 2000: members create the conversations, and we do not check what members say in advance.</p>
                <p>Glysmork is <B>not</B> a dating or matrimonial service, and it is <B>not</B> a medical, mental health, legal or financial service. Advice from other members or from our AI is not professional advice. If you are in crisis, please call a helpline listed on our <Link href="/community-guidelines" className={a}>Safety page</Link> or emergency services on 112.</p>
            </Section>

            <Section title="3. Who can use Glysmork">
                <List>
                    <li>You must be <B>at least 18 years old</B>. By signing up you confirm that you are.</li>
                    <li>You must give true details about yourself, including your age, and keep one personal account only.</li>
                    <li>You are responsible for keeping your login safe and for everything done through your account.</li>
                    <li>You may not use Glysmork if we have banned you before, or if Indian law forbids you from using it.</li>
                </List>
            </Section>

            <Section title="4. Your conduct">
                <p>You agree to follow our <Link href="/community-guidelines" className={a}>Community Guidelines</Link>. In particular, under Rule 3(1)(b) of the Information Technology (Intermediary Guidelines and Digital Media Ethics Code) Rules, 2021, you must not share, send, display or upload anything that:</p>
                <List>
                    <li>belongs to someone else and you have no right to;</li>
                    <li>is obscene, pornographic, paedophilic, invades someone&apos;s privacy (including bodily privacy), insults or harasses on the basis of gender, is racially or ethnically objectionable, encourages money laundering or gambling, or promotes enmity between groups on the basis of religion or caste with the intent to incite violence;</li>
                    <li>is harmful to children;</li>
                    <li>infringes a patent, trademark, copyright or other proprietary right;</li>
                    <li>misleads people about where a message came from, or knowingly spreads false information;</li>
                    <li>impersonates another person;</li>
                    <li>threatens the unity, integrity, defence, security or sovereignty of India, its friendly relations with other countries, or public order, incites a crime, or insults another nation;</li>
                    <li>contains a virus or any code designed to damage or interfere with a computer system;</li>
                    <li>is an online game that is not permitted under Indian law, or advertises one; or</li>
                    <li>breaks any law in force.</li>
                </List>
                <p>You also must not: sell or advertise without our permission; spam people; collect other members&apos; data; get around daily limits (for example with extra accounts); interfere with or attack the service; or record or share someone else&apos;s chat or call without their consent.</p>
            </Section>

            <Section title="5. Safety, reporting and moderation">
                <List>
                    <li>We do not run background checks on members. Be careful about what you share, and see our <Link href="/community-guidelines" className={a}>Safety tips</Link>.</li>
                    <li>You can <B>report</B> or <B>block</B> any member from the chat menu. Blocking stops that person from messaging or calling you.</li>
                    <li>We review reports. When a chat is reported, our moderators can read that chat to investigate, including messages that were &quot;deleted for everyone&quot;.</li>
                    <li><B>Automatic suspension:</B> if 10 different members report an account, it is suspended straight away and the member cannot log in. To ask for it to be reopened, the member contacts us at <Mail to={LEGAL.supportEmail} />; we review the reports and reopen the account if they were unfounded. Reporting the same person again only adds to your earlier report.</li>
                    <li>We may remove content, limit features, or suspend or close accounts that break these Terms or the law. Where reasonable, we tell you why and you can ask our Grievance Officer to review the decision.</li>
                    <li>We remove unlawful content when a court or the government lawfully orders us to, within the time the law sets.</li>
                </List>
            </Section>

            <Section title="6. Free use and daily limits">
                <p>Free accounts have daily limits that reset at midnight India time (IST). The current limits are shown on your dashboard and pricing page. At present they are 50 Smart Searches, 4 Profile Matches and 50 Roulette matches a day. We may change limits; we will show the new limits before they apply.</p>
            </Section>

            <Section title="7. Paid plans">
                <List>
                    <li>Paid plans give higher limits (currently 100 Profile Matches a day and unlimited Roulette). The price, length and benefits are shown before you pay, inclusive of applicable taxes.</li>
                    <li>Payments are processed by Razorpay. A plan starts as soon as payment succeeds and, if you already have a plan, is added to the end of it.</li>
                    <li><B>Plans do not renew automatically.</B> You are charged only when you choose to buy a plan.</li>
                    <li>Refunds and cancellations are covered by our <Link href="/refund" className={a}>Refund &amp; Cancellation Policy</Link>.</li>
                </List>
            </Section>

            <Section title="8. AI features">
                <p>Your quiz answers and searches are processed by AI services (see our <Link href="/privacy" className={a}>Privacy Policy</Link>). AI suggestions and profile summaries can be wrong or incomplete. To keep answers genuine, the onboarding quiz can be retaken at most twice a week.</p>
            </Section>

            <Section title="9. Your content">
                <p>You own what you post. You give us a non-exclusive, royalty-free licence to store, display and transmit it only as needed to run Glysmork. This licence ends when you delete the content or your account, except for copies we must keep as explained in the Privacy Policy.</p>
            </Section>

            <Section title="10. Closing your account">
                <p>You can delete your account at any time from <Link href="/profile" className={a}>Profile → Delete my account</Link>. We may suspend or close your account if you break these Terms or the law, or if we have to for legal reasons.</p>
            </Section>

            <Section title="11. Service availability">
                <p>We work to keep Glysmork running but cannot promise it will always be available or free of errors. We may need to pause it for maintenance. If a paid plan cannot be used for a long period because of a fault on our side, contact us and we will extend it fairly.</p>
            </Section>

            <Section title="12. Limitation of liability">
                <p>Glysmork connects people; members are responsible for what they say and do, online and offline. To the extent the law allows, we are not liable for indirect or consequential losses, or for the conduct of other members. Our total liability to you for any claim is limited to the amount you paid us in the 12 months before the claim. Nothing in these Terms limits liability that cannot be limited by law, including your rights under the Consumer Protection Act, 2019, or liability for our own negligence or failure to protect your data as the law requires.</p>
            </Section>

            <Section title="13. Changes to these Terms">
                <p>If we make an important change, we will tell you by email or in the app at least 7 days before it takes effect. If you do not agree, you can delete your account before then.</p>
            </Section>

            <Section title="14. Law and disputes">
                <p>These Terms are governed by the laws of India. Please first contact our <Link href="/grievance" className={a}>Grievance Officer</Link> so we can try to fix the problem. Subject to your rights as a consumer to approach a consumer commission, the courts in India have jurisdiction.</p>
            </Section>

            <Section title="15. Contact">
                <p>{operatorWithAddress()}. Email: <Mail to={LEGAL.supportEmail} />. See also our <Link href="/contact" className={a}>Contact page</Link>.</p>
            </Section>
        </LegalPage>
    );
}
