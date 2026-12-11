import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostedTestUrl } from '../src/utils/paymentCheckout.js';

test('only the matching Stripe-hosted sandbox session is a valid checkout destination', () => {
    const id = 'cs_test_123456789';
    const url = 'https://checkout.stripe.com/c/pay/' + id + '#fragment';
    assert.equal(hostedTestUrl(url,id),url);
    assert.equal(hostedTestUrl(url,null),url);
    assert.throws(() => hostedTestUrl(url,'cs_test_anotherId'));
    for (const bad of [url.replace('cs_test','cs_live'),url.replace('https','http'),
        url.replace('.com','.com.attacker.invalid'),url.replace('.com','.com@attacker.invalid'),
        url.replace('#','?next='),url.replace('/c/pay/','/go/../c/pay/')]) {
        assert.throws(() => hostedTestUrl(bad,id));
    }
});
