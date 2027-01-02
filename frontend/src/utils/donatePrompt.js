// Pages people open to do one thing, mostly from a link in an email. The donate prompt would cover the button they came for.
const QUIET_PAGES = ['/attendance', '/attendance/reminders', '/pay-confirm', '/shift-confirm', '/forgot-password', '/reset-password', '/privacy'];

export const showsDonatePrompt = (pathname) => !pathname.startsWith('/how-to/') && !QUIET_PAGES.includes(pathname.replace(/\/+$/, ''));
