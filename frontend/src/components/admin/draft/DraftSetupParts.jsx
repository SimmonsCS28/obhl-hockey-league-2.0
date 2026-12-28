import { fullName } from './draftSetup';

const PATHS = {
    check: 'M5 12.5l4.5 4.5L19 7.5',
    warn: 'M12 7v6M12 17v.01M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18',
    arrow: 'M4 12h15M13 6l6 6-6 6',
    x: 'M6 6l12 12M18 6L6 18',
    lock: 'M7 11V8a5 5 0 0 1 10 0v3M5 11h14v9H5z',
    file: 'M7 3h7l4 4v14H7zM14 3v4h4',
    plus: 'M12 5v14M5 12h14',
    minus: 'M5 12h14',
    search: 'M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M16.5 16.5L21 21',
    dot: 'M12 5a7 7 0 1 0 0 14a7 7 0 1 0 0-14'
};

export function Icon({ name, size = 18, weight = 2.6 }) {
    return (
        <svg className="obi-setup-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={PATHS[name]} />
        </svg>
    );
}

/** A plain jersey in the team's colour. */
export function Jersey({ color, size = 32 }) {
    return (
        <svg className="obi-setup-icon" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
            <path d="M11 4c1.6 2.4 8.4 2.4 10 0l7 4.2-2.6 7.2-3.4-1V28H10V14.4l-3.4 1L4 8.2z" fill={color}
                stroke="rgba(255,255,255,.55)" strokeWidth="1.3" strokeLinejoin="round" />
        </svg>
    );
}

/** A name that shows the email they signed up with while it is pointed at, tapped, or reached with Tab. */
export function PersonName({ person, right = false, struck = false }) {
    const name = <span className={struck ? 'is-struck' : undefined}>{fullName(person)}</span>;
    if (!person.email) return name;
    return (
        <span className={`obi-setup-named ${right ? 'is-right' : ''}`} tabIndex={0}>
            {name}
            <span className="obi-setup-mail" role="tooltip">{person.email}</span>
        </span>
    );
}

const NOTICE_ICON = { stop: 'warn', warn: 'warn', good: 'check' };

/** `flag` is the short coloured line that says what sort of message this is. */
export function Notice({ kind = 'info', flag, title, children, actions }) {
    const icon = NOTICE_ICON[kind] && <Icon name={NOTICE_ICON[kind]} size={flag ? 20 : 22} />;
    return (
        <div className={`obi-setup-notice is-${kind}`} role={kind === 'stop' ? 'alert' : undefined}>
            {flag && <div className="obi-setup-notice-flag">{icon}{flag}</div>}
            {title && <div className="obi-setup-notice-title">{!flag && icon}{title}</div>}
            {children && <div className="obi-setup-notice-text">{!flag && !title && icon}<div>{children}</div></div>}
            {actions && <div className="obi-setup-actions">{actions}</div>}
        </div>
    );
}

/** A heading with how many are left beside it. */
export function CountedHeading({ title, left, word, children }) {
    return (
        <div className="obi-setup-heading">
            <h3>{title}</h3>
            <span className={`obi-setup-pill ${left ? '' : 'is-done'}`} aria-live="polite">
                <Icon name={left ? 'dot' : 'check'} size={15} weight={3} />
                {left ? `${left} ${word}` : 'All done'}
            </span>
            {children}
        </div>
    );
}

/** A row of buttons where one is the answer. Pressing the answer again takes it back when `onChange` allows it. */
export function Answer({ label, value, options, onChange, small = false }) {
    return (
        <span className={`obi-setup-answer ${small ? 'is-small' : ''}`} role="group" aria-label={label}>
            {options.map(([option, text]) => (
                <button key={text} type="button" className="obi-setup-btn" aria-pressed={value === option} onClick={() => onChange(option)}>
                    {value === option && <Icon name="check" size={17} weight={3} />}
                    {text}
                </button>
            ))}
        </span>
    );
}

export function Search({ value, onChange, placeholder, label }) {
    return (
        <label className="obi-setup-search">
            <Icon name="search" size={20} weight={2.2} />
            <input className="obi-setup-field" type="search" autoComplete="off" placeholder={placeholder} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
        </label>
    );
}
