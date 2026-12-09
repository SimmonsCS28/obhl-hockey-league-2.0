import test from 'node:test';
import assert from 'node:assert/strict';
import { isBrowserFill, matchesAutofill } from '../src/utils/autofillGuard.js';

const field = (autofilled) => ({
    matches: (selector) => autofilled && (selector === ':autofill' || selector === ':-webkit-autofill'),
});
const oldBrowserField = (autofilled) => ({
    matches: (selector) => {
        if (selector === ':autofill') throw new SyntaxError('unsupported');
        return autofilled && selector === ':-webkit-autofill';
    },
});

test("Chrome's autofill and password manager fills (a plain Event) are refused", () => {
    assert.equal(isBrowserFill({ type: 'input' }, field(true)), true);
    assert.equal(isBrowserFill({ type: 'change' }, field(false)), true);
    assert.equal(isBrowserFill(undefined, field(false)), true);
});

test("the admin's own typing, pasting, deleting and undoing are accepted", () => {
    for (const inputType of ['insertText', 'insertCompositionText', 'insertFromPaste', 'insertFromDrop',
        'deleteContentBackward', 'deleteByCut', 'historyUndo']) {
        assert.equal(isBrowserFill({ inputType }, field(false)), false, inputType);
    }
});

test('typing still counts as the admin even if the field is somehow still marked autofilled', () => {
    assert.equal(isBrowserFill({ inputType: 'insertText' }, field(true)), false);
});

test("a replacement on an autofilled field is the browser's fill; on a plain field it is spellcheck", () => {
    assert.equal(isBrowserFill({ inputType: 'insertReplacementText' }, field(true)), true);
    assert.equal(isBrowserFill({ inputType: 'insertReplacementText' }, field(false)), false);
});

test('matchesAutofill falls back to :-webkit-autofill and tolerates missing elements', () => {
    assert.equal(matchesAutofill(oldBrowserField(true)), true);
    assert.equal(matchesAutofill(oldBrowserField(false)), false);
    assert.equal(matchesAutofill(null), false);
    assert.equal(matchesAutofill({}), false);
});
