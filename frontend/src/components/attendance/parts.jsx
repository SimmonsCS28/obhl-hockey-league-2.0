import { Link } from 'react-router-dom';
import { resolveTeamColor } from '../../constants/teamColors';
import { WORD } from '../../utils/attendance';
import './attendance.css';

const PATHS = {
    empty: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16',
    check: 'M5 12.5l4.5 4.5L19 7.5',
    cross: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
    busy: 'M12 4a8 8 0 1 1-8 8',
    barred: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16M6.5 6.5l11 11',
    alert: 'M12 7v6M12 17v.01M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18',
    down: 'M6 9l6 6 6-6',
    up: 'M6 15l6-6 6 6',
    next: 'M9 6l6 6-6 6',
    minus: 'M5 12h14',
    plus: 'M5 12h14M12 5v14',
};

export function Icon({ name, size = 18, weight = 2.4 }) {
    return (
        <svg className={`attendance-icon attendance-icon--${name}`} width={size} height={size} viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={PATHS[name]} />
        </svg>
    );
}

export function Club({ club, link = true }) {
    if (!club) return <span className="attendance-club">TBD</span>;
    const name = <><span className="attendance-dot" style={{ background: resolveTeamColor(club.color) }} />{club.name}</>;
    return link ? <Link className="attendance-club" to={`/teams/${club.id}`}>{name}</Link> : <span className="attendance-club">{name}</span>;
}

const CHOICES = [['GOING', 'check'], ['OUT', 'cross']];

/**
 * Going and Out. With no reply the two look the same, so neither seems chosen already. Each state
 * has its own icon as well as its own color.
 */
export function AnswerButtons({ label, reply, saving, retry, suspended, onAnswer, size = 'row' }) {
    const look = choice => {
        if (suspended && choice === 'GOING') return 'barred';
        if (saving) return saving === choice ? 'busy' : 'other';
        if (reply === choice) return 'chosen';
        return reply && retry !== choice ? 'other' : 'free';
    };
    return (
        <div className={`attendance-answers attendance-answers--${size}`} role="group" aria-label={label} aria-busy={!!saving}>
            {CHOICES.map(([choice, icon]) => {
                const state = look(choice);
                return (
                    <button key={choice} type="button" disabled={state === 'barred'} aria-pressed={state === 'chosen'}
                        className={`attendance-button attendance-answer attendance-answer--${choice.toLowerCase()} attendance-answer--${state}`}
                        onClick={() => onAnswer(choice)}>
                        <Icon name={{ chosen: icon, busy: 'busy', barred: 'barred' }[state] || 'empty'} weight={state === 'chosen' ? 3 : 2.2} />
                        {state === 'busy' ? 'Saving…' : WORD[choice]}
                    </button>
                );
            })}
        </div>
    );
}

export function Note({ tone, text }) {
    return (
        <div className={`attendance-note attendance-note--${tone}`} role="status">
            <Icon name={tone === 'stop' ? 'barred' : 'alert'} size={20} />
            <span>{text}</span>
        </div>
    );
}
