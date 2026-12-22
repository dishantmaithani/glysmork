import type { Metadata } from 'next';
import Link from 'next/link';
import LegalPage, { Section, List, B, Mail } from '@/components/LegalPage';
import { LEGAL } from '@/lib/legal';

export const metadata: Metadata = { title: 'Community Guidelines & Safety — Glysmork' };

const a = 'text-teal-700 font-medium hover:underline';

export default function CommunityGuidelines() {
    return (
        <LegalPage
            title="Community Guidelines & Safety"
            intro={<p>Glysmork works when people feel safe talking to someone new. These rules apply to profiles, messages, voice and video calls. Breaking them can get content removed or an account suspended or banned. They are part of our <Link href="/terms" className={a}>Terms of Service</Link>.</p>}
        >
            <Section title="1. Adults only">
                <p>You must be 18 or older. Any sexual content involving, or contact aimed at, anyone under 18 is banned and will be reported to the police.</p>
            </Section>

            <Section title="2. Be respectful">
                <List>
                    <li>No harassment, bullying, threats, stalking, or repeatedly contacting someone who has said no or stopped replying.</li>
                    <li>No hate speech or abuse based on religion, caste, race, gender, sexual orientation, disability, region or language.</li>
                    <li>No unwanted sexual messages, and no nudity or sexual acts on video calls.</li>
                </List>
            </Section>

            <Section title="3. Be real">
                <List>
                    <li>Use your own photo and true details. No fake profiles or pretending to be someone else.</li>
                    <li>One personal account per person.</li>
                </List>
            </Section>

            <Section title="4. No scams, selling or illegal activity">
                <List>
                    <li>No asking for money, OTPs, passwords or bank details. No investment, job, loan or crypto schemes.</li>
                    <li>No advertising, spam or links to other services without our permission.</li>
                    <li>No drugs, weapons, gambling, or anything else illegal in India.</li>
                </List>
            </Section>

            <Section title="5. Respect privacy">
                <List>
                    <li>Do not record, screenshot or share someone&apos;s chat, call, photo or personal details without their consent.</li>
                    <li>Never share or threaten to share intimate images of anyone.</li>
                </List>
            </Section>

            <Section title="6. Report and block">
                <p>If someone makes you uncomfortable, open the chat menu and tap <B>Report</B> or <B>Block</B>. Blocking stops them from messaging or calling you, and they are not told. Reports are reviewed by our moderators; when a chat is reported, they can read that chat to investigate. You can also write to our <Link href="/grievance" className={a}>Grievance Officer</Link>.</p>
            </Section>

            <Section title="7. Staying safe">
                <List>
                    <li>We do not do background checks. Anyone can say anything about themselves.</li>
                    <li>Keep your phone number, address, workplace, financial details and OTPs private, especially with people you have just met.</li>
                    <li>Video calls can be recorded by the other person on their own device. Do not do anything on camera you would not want shared.</li>
                    <li>If you decide to meet someone in person, meet in a busy public place, tell a friend where you are going, and arrange your own travel.</li>
                    <li>If someone threatens or blackmails you, stop replying, keep screenshots, report them, and contact the police.</li>
                </List>
            </Section>

            <Section title="8. Emotional support and &quot;Vent buddy&quot;">
                <p>Members can talk about how they feel, but other members and our AI are not counsellors, doctors or therapists, and Glysmork is not a crisis service. If you or someone else is in danger or thinking about suicide or self-harm, please reach out now:</p>
                <List>
                    <li><B>Emergency (police, ambulance, fire): 112</B></li>
                    <li><B>Tele-MANAS</B>, the Government of India&apos;s free 24x7 mental health helpline: <B>14416</B> or 1-800-891-4416</li>
                    <li><B>iCall</B> (TISS) counselling: 9152987821</li>
                    <li><B>Cyber crime</B>, online fraud or harassment: <B>1930</B> or cybercrime.gov.in</li>
                    <li><B>Women Helpline: 181</B></li>
                </List>
            </Section>

            <Section title="9. What happens if rules are broken">
                <p>If <B>10 different members</B> report an account, it is suspended automatically until our support team reviews it. A suspended member can email <Mail to={LEGAL.supportEmail} /> to ask for the account to be reopened.</p>
                <p>Depending on how serious it is, we may warn you, remove content, lower your Trust Score, limit features, or suspend or permanently ban your account. Serious illegal activity is reported to the authorities. If you think we got it wrong, write to <Mail to={LEGAL.grievanceEmail} />.</p>
            </Section>
        </LegalPage>
    );
}
