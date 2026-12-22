// Only the isolated browser harness substitutes this module, using its own Vite instance.
export const checkoutDescription = 'Checkout opens on Stripe. Use only sandbox payment details and a synthetic email.';

export function navigateToCheckout(validatedUrl) {
    window.location.assign(validatedUrl);
}
