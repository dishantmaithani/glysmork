import type { Metadata } from 'next';
import LegalPage, { Section, List, B, Mail } from '@/components/LegalPage';
import { LEGAL } from '@/lib/legal';

export const metadata: Metadata = { title: 'Refund & Cancellation Policy — Glysmork' };

export default function RefundPolicy() {
    return (
        <LegalPage
            title="Refund & Cancellation Policy"
            intro={<p>This policy covers Glysmork Pro plans bought on {LEGAL.siteUrl}. Glysmork sells a digital service only; nothing is shipped.</p>}
        >
            <Section title="1. Plans and renewal">
                <List>
                    <li>Plans are sold for a fixed period (weekly, monthly, 3 months, 6 months or yearly). The price, including taxes, is shown before you pay.</li>
                    <li>A plan starts as soon as payment succeeds.</li>
                    <li><B>Plans do not renew automatically.</B> There is nothing to cancel to stop future charges; you are only charged when you buy a plan yourself.</li>
                </List>
            </Section>

            <Section title="2. When you get a refund">
                <p>You will get a full refund if:</p>
                <List>
                    <li>you were charged but the plan was not added to your account;</li>
                    <li>you were charged twice for the same purchase; or</li>
                    <li>a fault on our side stopped you using the paid features for most of the plan period.</li>
                </List>
                <p>Other plans that have started are <B>not refundable</B> once activated, including part-used periods, because the extra limits are available from the moment you pay. This does not affect your rights under the Consumer Protection Act, 2019.</p>
            </Section>

            <Section title="3. If your account is suspended">
                <p>If we close your account because you broke our Terms or Community Guidelines, the unused part of a plan is not refunded. If we close your account for any other reason, we refund the unused part in proportion to the time left.</p>
            </Section>

            <Section title="4. How to ask for a refund">
                <p>Email <Mail to={LEGAL.supportEmail} /> within <B>7 days</B> of the payment with your username, the date and amount, and the Razorpay payment ID from your receipt. We reply within 2 working days.</p>
            </Section>

            <Section title="5. How refunds are paid">
                <p>Approved refunds go back to the original payment method through Razorpay within <B>5–7 working days</B>. Your bank may take a few more days to show it.</p>
            </Section>

            <Section title="6. Questions or complaints">
                <p>If you are not happy with how we handled your request, contact our Grievance Officer, {LEGAL.grievanceOfficerName}, at <Mail to={LEGAL.grievanceEmail} />. You can also approach the National Consumer Helpline (1915 or consumerhelpline.gov.in).</p>
            </Section>
        </LegalPage>
    );
}
