// Validate the destination a second time before handing the browser a bearer URL.
export function hostedTestUrl(value, expectedSession) {
    const url = new URL(value);
    const session = url.pathname.split('/').pop();
    if (!/^https:\/\/checkout\.stripe\.com\/c\/pay\/cs_test_[A-Za-z0-9]{8,200}(#.*)?$/.test(value)
        || url.origin !== 'https://checkout.stripe.com' || (expectedSession && session !== expectedSession)) {
        throw new Error('Invalid Stripe test checkout destination.');
    }
    return url.href;
}
