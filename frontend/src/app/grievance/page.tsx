import type { Metadata } from 'next';
import LegalPage, { Section, List, B, Mail } from '@/components/LegalPage';
import { LEGAL, operator } from '@/lib/legal';

export const metadata: Metadata = { title: 'Grievance Officer — Glysmork' };

export default function Grievance() {
    return (
        <LegalPage
            title="Grievance Officer"
            intro={<p>This page is published under Rule 3(2) of the Information Technology (Intermediary Guidelines and Digital Media Ethics Code) Rules, 2021, as amended in 2026, the Digital Personal Data Protection Act, 2023, and the Consumer Protection (E-Commerce) Rules, 2020.</p>}
        >
            <Section title="Grievance Officer">
                <p>
                    {LEGAL.grievanceOfficerName && <><B>{LEGAL.grievanceOfficerName}</B><br /></>}
                    {LEGAL.grievanceOfficerDesignation}, {operator()}<br />
                    {LEGAL.address && <>{LEGAL.address}<br /></>}
                    Email: <Mail to={LEGAL.grievanceEmail} />
                    {LEGAL.phone && <><br />Phone: {LEGAL.phone}</>}
                </p>
            </Section>

            <Section title="What you can complain about">
                <List>
                    <li>A member or content on Glysmork that breaks our Terms, Community Guidelines or the law.</li>
                    <li>Content that shows you, or impersonates you, without your consent.</li>
                    <li>How we handle your personal data, or a request about your data rights.</li>
                    <li>A payment, refund or plan problem.</li>
                    <li>A decision we made about your account or content.</li>
                </List>
            </Section>

            <Section title="How to complain">
                <p>Email <Mail to={LEGAL.grievanceEmail} /> with:</p>
                <List>
                    <li>your name, username and email;</li>
                    <li>the username of the member involved, if any, and what happened (with dates and screenshots if you have them); and</li>
                    <li>what you would like us to do.</li>
                </List>
                <p>For a problem with a specific member, the fastest way is also to use <B>Report</B> in the chat menu.</p>
            </Section>

            <Section title="How long we take">
                <List>
                    <li>We acknowledge every complaint within <B>24 hours</B>.</li>
                    <li>We resolve it within <B>7 days</B> and tell you what we did and why.</li>
                    <li>Content that shows a person nude or in a sexual act without their consent, or that impersonates someone (including morphed or AI-made &quot;deepfake&quot; images), is removed within <B>2 hours</B> of your complaint.</li>
                    <li>Complaints asking us to remove other unlawful content are acted on within <B>36 hours</B>.</li>
                    <li>Lawful removal orders from a court or the government are acted on within <B>3 hours</B>.</li>
                </List>
            </Section>

            <Section title="If you are not satisfied">
                <List>
                    <li>For a decision about content or your account, you can appeal to the Grievance Appellate Committee within 30 days at <a href="https://gac.gov.in" className="text-teal-700 font-medium hover:underline" target="_blank" rel="noopener noreferrer">gac.gov.in</a>.</li>
                    <li>For a personal data complaint, you can approach the Data Protection Board of India.</li>
                    <li>For a payment or consumer complaint, you can contact the National Consumer Helpline (1915) or a consumer commission.</li>
                </List>
            </Section>
        </LegalPage>
    );
}
