import heroBg from '../../assets/images/buzzard-full.jpg';
import './PrivacyPage.css';

// TODO before the app is submitted to a store: the league's public contact address.
const CONTACT_EMAIL = '';
const UPDATED = 'December 27, 2026';

function Contact() {
    return CONTACT_EMAIL
        ? <>email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></>
        : <>contact your league commissioner</>;
}

function PrivacyPage() {
    return (
        <div className="obi-page">
            <section className="obi-page-hero">
                <img src={heroBg} alt="" className="obi-page-hero-bg" />
                <div className="obi-page-hero-overlay" />
                <div className="obi-page-hero-inner">
                    <div className="obi-eyebrow">Old Buzzard Hockey League</div>
                    <h1 className="obi-page-title">PRIVACY POLICY</h1>
                    <p className="obi-page-sub">Last updated {UPDATED}</p>
                </div>
            </section>

            <article className="obi-privacy">
                <p>
                    This policy covers oldbuzzardhockey.com and the OBHL phone app, run by the Old Buzzard
                    Hockey League (OBHL) in Sun Prairie, Wisconsin. We use your information to run the
                    league. We don&rsquo;t sell it, and we don&rsquo;t use advertising or tracking tools.
                </p>

                <h2>What we keep</h2>
                <ul>
                    <li><strong>Account:</strong> your name, username, email address, phone number if you gave one, and when you signed in. Passwords and recovery answers are stored scrambled, so we can&rsquo;t read them.</li>
                    <li><strong>League records:</strong> your teams, jersey number, position, games, goals, assists, penalties, suspensions and registration details, such as a skill rating or who you asked to play with.</li>
                    <li><strong>Player profile (optional):</strong> a photo, birth date, hometown, height, weight and which way you shoot.</li>
                    <li><strong>Taking part:</strong> your availability, game attendance answers, poll votes, food orders placed through the site, and the shifts and pay totals of goalies, referees and scorekeepers.</li>
                    <li><strong>Server logs:</strong> our web server records basic details of each visit, such as the IP address and the page requested, to keep the site running and secure.</li>
                </ul>

                <h2>What other people can see</h2>
                <p>
                    Anyone can see schedules, scores, standings, rosters and player stats, along with the
                    photo and details you add to your player profile. We show your age, never your birth date.
                </p>
                <p>
                    Your email address and phone number are not shown to the public. League
                    administrators, coordinators and team managers can see what they need to run their part
                    of the league.
                </p>

                <h2>On your phone or computer</h2>
                <p>
                    The phone app keeps your sign-in in the phone&rsquo;s secure storage and saves a copy of
                    your schedule so you can read it offline. It also stores any scorekeeping you practice.
                    Signing out removes your sign-in and saved schedule. The app doesn&rsquo;t ask for your
                    location, contacts, camera or microphone. The website keeps your sign-in and display
                    choices in your browser.
                </p>

                <h2>Who helps us run the league</h2>
                <p>
                    The site is hosted by Amazon Web Services, and league emails are sent through Resend.
                    They handle your information only to provide those services. The website also loads its
                    fonts from Google, which receives your IP address when it does. Donations are made on
                    PayPal under PayPal&rsquo;s own policy, and we never see your card details. We may also
                    share information if the law requires it.
                </p>

                <h2>How long we keep it, and deleting it</h2>
                <p>
                    We keep your account while you&rsquo;re part of the league, and we keep game results
                    and statistics as league history.
                </p>
                <p>
                    You can ask us to correct or delete your information at any time. To do that, <Contact /> and
                    say which account is yours. We will delete your account, contact details and player
                    profile within 30 days. Your name may stay in past game results and statistics unless you
                    ask us to remove it there too. We may keep pay records where the law requires it.
                </p>

                <h2>Security</h2>
                <p>
                    Information travels between your device and OBHL over an encrypted connection, and
                    access to private details is limited by role. No system is perfectly secure, so please
                    use a password you don&rsquo;t use anywhere else.
                </p>

                <h2>Children</h2>
                <p>OBHL is an adult league. The site and app are not meant for children under 13.</p>

                <h2>Changes and questions</h2>
                <p>
                    If this policy changes, we&rsquo;ll post the new version here with a new date. With any
                    question, <Contact />.
                </p>
            </article>
        </div>
    );
}

export default PrivacyPage;
