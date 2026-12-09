// Tells a browser's autofill or password-manager fill apart from the admin's own editing.
// Used by NoAutofillInput, which guards admin forms that hold ANOTHER member's login fields.

// Name of the CSS animation NoAutofillInput.css plays while a field is autofilled or previewed.
export const AUTOFILL_ANIMATION = 'obhl-autofill-detect';

export function matchesAutofill(element) {
    if (!element || typeof element.matches !== 'function') return false;
    for (const selector of [':autofill', ':-webkit-autofill']) {
        try {
            if (element.matches(selector)) return true;
        } catch {
            // Selector not supported by this browser; try the next one.
        }
    }
    return false;
}

/**
 * True when an input/change event was produced by the browser filling the field, not by the
 * admin. The admin's own edits (typing, IME, paste, drop, cut, delete, undo) arrive as an
 * InputEvent carrying an inputType. Chrome's password manager and autofill set the value and
 * fire a plain Event with no inputType. Firefox's fill is an InputEvent of type
 * insertReplacementText on a field it has marked :autofill. Spellcheck corrections use the
 * same type on an unmarked field, so they still count as the admin's edit.
 */
export function isBrowserFill(event, element) {
    const inputType = event && typeof event.inputType === 'string' ? event.inputType : '';
    if (!inputType) return true;
    return inputType === 'insertReplacementText' && matchesAutofill(element);
}
