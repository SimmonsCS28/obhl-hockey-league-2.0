// Pages people open to do one thing, mostly from a link in an email. The donate prompt would cover the button they came for.
const QUIET_PAGES = ['/attendance', '/attendance/reminders', '/pay-confirm', '/shift-confirm', '/reset-password', '/privacy'];

export const showsDonatePrompt = (pathname) => !QUIET_PAGES.includes(pathname.replace(/\/+$/, ''));
