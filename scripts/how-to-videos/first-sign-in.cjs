/**
 * "How to sign in for the first time", for everybody in the league. It's the video the welcome email links to, so it's
 * filmed the way the site looks on a phone.
 *
 * The password link comes from the site's own email, so email has to go to a small mail catcher on this computer.
 * HOWTO_REPLIES is the script that reads it. The member is one whose account nobody has signed in to yet. The site
 * sends somebody at most three links in 15 minutes, so start it again before filming a fourth time.
 */
const path = require('path'), { randomBytes } = require('crypto');
const { film } = require('./recorder.cjs');
const { phoneWith, inbox } = require('./phone.cjs');
const { mails } = require(path.resolve(process.env.HOWTO_REPLIES || 'build/howto/replies.cjs'));

const SITE = process.env.HOWTO_SITE || 'http://127.0.0.1:5299';
const OUT = path.resolve(process.argv.slice(2).find(a => !a.startsWith('--')) || 'build/howto/rec/first-sign-in');

const STEPS = ['', 'Press “Log In”', 'Ask for a password', 'Type your email', 'Open the email', 'Choose a password', 'Sign in'];
const near = (x, y, w) => ({ x, y, w, h: w * 948 / 1920 });
const PHONE = near(190, 12, 1010), TOP = near(400, 14, 640), FORM = near(400, 250, 640), NEW = near(400, 290, 640);
const EMAIL = 'matthew.applegarth@example.test', PASSWORD = randomBytes(7).toString('hex');

const silent = process.argv.includes('--silent');   // a practice run: quicker, without the voice

(async () => {
    const before = mails().length;
    await film({
        out: OUT, narrate: !silent, scale: silent ? 1 : 3, steps: STEPS,
        title: {
            big: 'How to sign in for the first time', small: 'For everyone in the league', note: 'The player in this video is made up.',
            endBig: 'You’re in', endSmall: 'See you at the rink',
            openSay: 'How to sign in for the first time.', closeSay: 'That’s it. See you at the rink.'
        },
        run: async ({ page, finish, wait, settle, say, show, click, type, scrollInside, zoom }) => {
            const phone = page.frameLocator('iframe');
            const button = (name) => phone.getByRole('button', { name });
            const html = (body) => (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: typeof body === 'function' ? body(r.request().url()) : body });
            const onPhone = async (link, ready) => {
                finish();
                await page.goto(SITE + '/howto-phone?' + encodeURIComponent(link));
                await ready.waitFor();
                await page.waitForTimeout(700);
            };
            await page.route('**/howto-phone?*', html(url => phoneWith(decodeURIComponent(url.split('?')[1]))));

            await onPhone('/?theme=none', phone.locator('.obi-burger'));
            zoom(PHONE, 0);
            await settle();
            await say('You already have an account. All you need is a password.', { lead: 1.6 });
            await say('Go to oldbuzzardhockey.com. Press the menu button, then “Log In”.', { step: 1, lead: 0.3 });
            zoom(TOP);
            await click(phone.locator('.obi-burger'), { ready: 0.62 });
            const login = phone.locator('.obi-nav-actions').getByRole('button', { name: 'Log In' });
            await show(login, 0.3);
            await say('On a wide screen, it’s already there at the top right.', { lead: 0.2 });
            await click(login, { ready: 0.85, after: () => button('Sign In').waitFor() });

            await say('You don’t have a password yet, so press “Forgot Password?”.', { step: 2, lead: 0.3 });
            zoom(FORM);
            await show(button('Forgot Password?'), 1.6);
            await say('Don’t press “Create Account”, or you could end up with two.', { lead: 0.2 });
            await show(button('Create Account'), 1.8, { hover: false });
            await click(button('Forgot Password?'), { ready: 0.9, after: () => button(/Email Me a Reset Link/).waitFor() });

            await say('Press “Email Me a Reset Link”.', { step: 3, lead: 0.3 });
            await click(button(/Email Me a Reset Link/), { ready: 0.75, after: () => phone.locator('input[type=email]').waitFor() });
            await say('Type the email you registered with, then press “Send Reset Link”.', { lead: 0.2 });
            await click(phone.locator('input[type=email]'), { ready: 0.1 });
            await type(EMAIL, { every: 0.055 });
            await click(button('Send Reset Link'), { ready: 0.85, after: () => phone.locator('.auth-alert--success').waitFor() });

            while (mails().length === before) await page.waitForTimeout(100);
            const mail = mails().at(-1), link = mail.html.match(/href="([^"]*\/reset-password\?[^"]*)"/)[1].replace(/&amp;/g, '&').replace(/^https?:\/\/[^/]+/, '');
            await page.route('**/howto-mail', html(inbox(mail)));
            await onPhone('/howto-mail', phone.getByText('Click here to reset'));
            zoom(TOP, 0);
            await settle();
            await say('Open the email, and press the link. It works for one hour.', { step: 4, lead: 0.4 });
            const there = phone.getByText('Click here to reset');
            await show(phone.locator('h1'), 1, { hover: false });
            await show(there, 1);
            await say('No email? Look in your spam folder, or try another address you use.', { lead: 2.2 });
            await click(there, { ready: 0.95, act: () => page.locator('iframe').evaluate((e, to) => { e.src = to; }, link), after: async () => { await button('Reset Password').waitFor(); await page.waitForTimeout(500); } });

            await say('Make up a password. Type it twice, then press “Reset Password”.', { step: 5, lead: 0.3 });
            zoom(NEW);
            await click(phone.locator('input[name=newPassword]'), { ready: 0.1 });
            await type(PASSWORD, { every: 0.045 });
            await click(phone.locator('input[name=confirmPassword]'), { ready: 0.1 });
            await type(PASSWORD, { every: 0.045 });
            await click(button('Reset Password'), { ready: 0.9, after: () => phone.getByText('Password reset successfully').waitFor() });
            wait(1);
            await button('Sign In').waitFor();
            await settle(500);

            await say('Now sign in with your email and your new password.', { step: 6, lead: 0.3 });
            zoom(FORM, 0.4);
            await click(phone.locator('#modal-email'), { ready: 0.1 });
            await type(EMAIL, { every: 0.05 });
            await click(phone.locator('#modal-password'), { ready: 0.1 });
            await type(PASSWORD, { every: 0.045 });
            await click(button('Sign In'), { ready: 0.9, after: async () => { await phone.locator('.dash-subnav-link').first().waitFor(); await page.waitForLoadState('networkidle'); await page.waitForTimeout(600); } });
            await say('This is your dashboard. It has your next game, your last score and your schedule.', { lead: 0.3 });
            zoom(PHONE, 0.8);
            const screen = { evaluate: (f, a) => phone.locator('html').evaluate(f, a), boundingBox: () => page.locator('iframe').boundingBox() };
            await scrollInside(screen, phone.locator('#my-week'), 128);
            wait(1.6);
            await scrollInside(screen, phone.locator('.dash-sched-head'), 300);
            wait(1.4);
            await say('From now on, just press “Log In”.', { lead: 1.6 });
            wait(0.8);
        }
    });
})().catch(e => { console.error('STOPPED', e.message); process.exit(1); });
