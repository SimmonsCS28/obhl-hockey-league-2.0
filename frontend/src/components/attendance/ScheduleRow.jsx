import { Link } from 'react-router-dom';
import { longNight, playerNote } from '../../utils/attendance';
import { fmtGameDate, fmtGameTime } from '../../utils/gameTime';
import { AnswerButtons, Note } from './parts';

/**
 * One upcoming game in My Schedule, for a player whose schedule takes answers. A game in a league
 * with attendance off, or one they play in goal, has no `mine` and shows no buttons.
 */
export default function ScheduleRow({ game, home, away, league, mine, saving, result, onAnswer }) {
    // A page left open can be showing the old night, and the answers are refreshed first.
    const when = mine?.startsAt || game.gameDate;
    const note = mine && playerNote(mine, result);
    return (
        <div className="attendance-row">
            <div className="attendance-row-game">
                <div className="attendance-row-date">
                    <div className="attendance-row-day">{fmtGameDate(when, { weekday: 'short' }).toUpperCase()}</div>
                    <div className="attendance-row-night">{fmtGameDate(when)}</div>
                </div>
                <div className="attendance-row-info">
                    <div className="attendance-row-teams">{home} <span className="attendance-vs">vs</span> {away}</div>
                    <div className="attendance-row-meta">{[league, fmtGameTime(when), game.rink].filter(Boolean).join(' · ')}</div>
                </div>
                <Link className="attendance-link" to={`/game/${game.id}/preview`} aria-label={`Preview ${home} vs ${away}`}
                    state={{ from: '/dashboard', backLabel: 'Dashboard', fromTeamId: game.playerTeamId }}>Preview</Link>
            </div>
            {mine?.open ? (
                <AnswerButtons label={`Your answer for ${longNight(mine.gameNight)}`} reply={mine.reply} saving={saving}
                    retry={result?.choice} suspended={!!mine.suspension} onAnswer={choice => onAnswer(mine, choice)} />
            ) : <div className="attendance-row-gap" />}
            {note && <Note {...note} />}
        </div>
    );
}
