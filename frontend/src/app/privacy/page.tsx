import type { Metadata } from 'next';
import Link from 'next/link';
import LegalPage, { Section, List, B, Mail } from '@/components/LegalPage';
import { LEGAL, operatorWithAddress, grievanceOfficer } from '@/lib/legal';

export const metadata: Metadata = { title: 'Privacy Policy — Glysmork' };

export default function PrivacyPolicy() {
    return (
        <LegalPage
            title="Privacy Policy"
            intro={<p>This policy explains what personal data Glysmork collects, why, who we share it with, how long we keep it and what rights you have. It is written to meet India&apos;s Digital Personal Data Protection Act, 2023 (&quot;DPDP Act&quot;) and the Information Technology Act, 2000 and its rules. In this policy &quot;Glysmork&quot;, &quot;we&quot; and &quot;us&quot; mean {operatorWithAddress()}, which is the Data Fiduciary for your data.</p>}
        >
            <Section title="1. Who can use Glysmork">
                <p>Glysmork is only for people who are <B>18 or older</B>. We do not knowingly collect data from anyone under 18. If we learn that an account belongs to someone under 18, we will close it and delete its data. If you believe a child is using Glysmork, write to <Mail to={LEGAL.grievanceEmail} />.</p>
            </Section>

            <Section title="2. What we collect">
                <List>
                    <li><B>Account details:</B> email address, password (stored only as a secure hash), username, and the sign-in token Google gives us if you sign in with Google.</li>
                    <li><B>Profile details you give us:</B> age, gender, languages, profile photo, bio, and your answers to the onboarding quiz.</li>
                    <li><B>What our AI works out from your answers:</B> a short personality and communication summary, interests, areas of expertise and topics, and number-based &quot;embeddings&quot; of these used for matching.</li>
                    <li><B>Searches and matches:</B> what you search for (&quot;who do you want to meet?&quot;), saved offline searches, filters, and who you were matched with.</li>
                    <li><B>Messages and calls:</B> the text of your chats; for voice and video calls only details such as time, length and whether the call connected. <B>We do not record or store the sound or video of calls.</B> Calls connect directly between devices where possible, or through our relay server, which passes the encrypted stream on without saving it.</li>
                    <li><B>Safety data:</B> reports and blocks you make or receive, your Trust Score and the events that changed it, and moderation decisions.</li>
                    <li><B>Payments:</B> plan bought, amount, date and Razorpay order and payment IDs. Your card, UPI or bank details go to Razorpay, not to us.</li>
                    <li><B>Device and usage data:</B> IP address, browser and device type, login times, when you were last online, and a push-notification token if you allow notifications.</li>
                </List>
            </Section>

            <Section title="3. Why we use it (purposes)">
                <p>We process your data only for these purposes, on the basis of the consent you give when you sign up, or where the DPDP Act allows it without consent (for example to meet a legal duty):</p>
                <List>
                    <li>Creating and running your account and signing you in.</li>
                    <li>Matching you with people: understanding your quiz answers and searches with AI, and comparing them with other members.</li>
                    <li>Letting you chat and call other members.</li>
                    <li>Keeping the community safe: Trust Scores, reviewing reports, stopping spam, fraud and abuse, and acting on blocks.</li>
                    <li>Taking payments and keeping the financial records the law requires.</li>
                    <li>Sending you service messages (for example a new message or a policy change).</li>
                    <li>Meeting legal obligations, such as answering lawful requests from government agencies.</li>
                </List>
                <p>We do <B>not</B> sell your personal data, and we do not use it for third-party advertising.</p>
            </Section>

            <Section title="4. AI processing">
                <p>To match you, your quiz answers and searches are sent to AI language-model providers (currently <B>Groq</B> and <B>Google Gemini</B>). They process the text to return a summary or a match and act as our data processors. The AI&apos;s summary of you is shown on your profile page under &quot;How the AI sees you&quot;; you can hide it from others, retake the quiz, or delete it by deleting your account. AI results can be wrong, and no decision with legal effect on you is made by AI alone.</p>
            </Section>

            <Section title="5. Who we share data with">
                <List>
                    <li><B>Other members:</B> your username, photo, age, gender, bio, interests and online status are visible to members you are shown to. You control what is public in your profile settings. Anything you send in a chat is seen by the person you send it to, and they can download a copy of that chat.</li>
                    <li><B>Service providers (data processors):</B> Amazon Web Services (hosting and storage), Groq and Google Gemini (AI), Razorpay (payments), Google (sign-in) and Google Firebase (push notifications). They may only use your data to provide their service to us.</li>
                    <li><B>Authorities:</B> when Indian law requires it, for example a lawful order from a court or a government agency under the IT Act, or to protect someone from serious harm.</li>
                </List>
            </Section>

            <Section title="6. Data stored outside India">
                <p>Some of our providers (such as the AI providers) process data on servers outside India. We only use providers in countries to which the Government of India has not restricted transfers under the DPDP Act.</p>
            </Section>

            <Section title="7. How long we keep it">
                <List>
                    <li><B>Your account and profile:</B> while your account is open. When you delete your account, your profile, photo, quiz answers, AI summary and embeddings are erased straight away.</li>
                    <li><B>Chats:</B> Roulette chats are temporary and are deleted within 24 hours after the chat ends. Direct-message chats are kept while either person still has an account, because they belong to both people. When you delete your account, messages you sent stay visible to the other person, but your name is replaced with an anonymous &quot;deleted_…&quot; label.</li>
                    <li><B>Reports and safety records:</B> kept until the review is finished and then for up to 1 year to deal with repeat abuse and legal claims.</li>
                    <li><B>Payment records:</B> kept for the period required by Indian tax and accounting law (generally 8 years), with your name and email removed once your account is deleted.</li>
                    <li><B>After you delete your account:</B> where the IT Rules require it, we may keep the information needed for investigations for 180 days, or longer if a court or government agency asks.</li>
                </List>
            </Section>

            <Section title="8. Your rights">
                <p>Under the DPDP Act you have the right to:</p>
                <List>
                    <li><B>Get a summary</B> of your personal data we hold and who we shared it with. You can download a copy yourself from <Link href="/profile" className="text-teal-700 font-medium hover:underline">Profile → Download my data</Link>.</li>
                    <li><B>Correct or update</B> it. Most of it you can change yourself on your profile page.</li>
                    <li><B>Erase it and withdraw consent.</B> Use <Link href="/profile" className="text-teal-700 font-medium hover:underline">Profile → Delete my account</Link>, or write to us. Withdrawing consent is as easy as giving it; it does not affect what we did before.</li>
                    <li><B>Nominate</B> someone to use these rights for you if you die or become unable to.</li>
                    <li><B>Complain</B> to our Grievance Officer (below). If you are not satisfied with our answer, you can complain to the Data Protection Board of India.</li>
                </List>
                <p>To use any right, write to <Mail to={LEGAL.privacyEmail} /> from your account&apos;s email address. We reply within 30 days at the latest.</p>
            </Section>

            <Section title="9. Security">
                <p>We protect your data with HTTPS encryption, hashed passwords, access controls, rate limits and backups. No system is perfectly secure. If a personal data breach happens, we will inform you and the Data Protection Board of India as the DPDP Act requires, and tell you what we are doing about it.</p>
            </Section>

            <Section title="10. Cookies and browser storage">
                <p>Glysmork does not use advertising or tracking cookies. We store your login tokens and basic settings in your browser&apos;s local storage so you stay signed in. Google sets a cookie when you use &quot;Sign in with Google&quot;, and Razorpay stores a device ID to prevent payment fraud. These are needed for the service to work.</p>
            </Section>

            <Section title="11. Grievance Officer and contact">
                <p>{grievanceOfficer()}<br />{operatorWithAddress()}<br />Email: <Mail to={LEGAL.grievanceEmail} /></p>
                <p>See the <Link href="/grievance" className="text-teal-700 font-medium hover:underline">Grievance Officer page</Link> for how complaints are handled and how long we take.</p>
            </Section>

            <Section title="12. Changes to this policy">
                <p>If we change this policy in a way that matters, we will tell you by email or in the app before the change takes effect, and ask for your consent again where the law requires it. The date at the top shows the latest version.</p>
            </Section>
        </LegalPage>
    );
}
