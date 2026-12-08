import { useState } from 'react';
import { AUTOFILL_ANIMATION, isBrowserFill } from '../../utils/autofillGuard';
import './NoAutofillInput.css';

/**
 * An <input> for admin forms that hold ANOTHER member's login fields (username, email,
 * password): Edit/Create User and "Also create as User". Chrome's password manager reads those
 * as a login form and puts the signed-in admin's own saved login into them. It ignores
 * autoComplete="off" for credentials, so markup hints alone don't stop it.
 *
 * - The field stays read-only until the admin clicks or tabs into it. Password managers skip
 *   read-only fields.
 * - Unlocking is permanent for the field's life, so any later value the browser writes in is
 *   refused. Only the admin's own edits reach onValueChange, and React then restores the
 *   controlled value. See isBrowserFill.
 * - Chrome can also show a saved login in the field without telling the page. The CSS plays an
 *   animation on autofilled fields, and its animationstart puts the real value back.
 *
 * Read-only fields skip the browser's `required` and type checks until unlocked, so a form using
 * this must validate its own required fields on submit.
 */
export default function NoAutofillInput({ value, onValueChange, className = '', autoComplete = 'off', ...rest }) {
    const [unlocked, setUnlocked] = useState(false);
    const unlock = () => setUnlocked(true);

    const handleChange = (e) => {
        if (isBrowserFill(e.nativeEvent, e.target)) return;
        onValueChange(e.target.value);
    };

    const handleAnimationStart = (e) => {
        if (e.animationName !== AUTOFILL_ANIMATION) return;
        // Writing the value from script clears Chrome's autofill state and the value it showed.
        const el = e.currentTarget;
        el.value = '';
        el.value = value ?? '';
    };

    return (
        <input
            {...rest}
            className={`no-autofill-input ${className}`.trim()}
            value={value}
            onChange={handleChange}
            readOnly={!unlocked}
            onPointerDown={unlock}
            onFocus={unlock}
            onAnimationStart={handleAnimationStart}
            autoComplete={autoComplete}
            data-lpignore="true"
            data-1p-ignore="true"
            data-bwignore="true"
            data-form-type="other"
        />
    );
}
