import { Link } from 'react-router-dom';
import { resolveTeamColor } from '../../constants/teamColors';
import { longNight, playerNote, question } from '../../utils/attendance';
import { fmtGameDate, fmtGameTime } from '../../utils/gameTime';
import { AnswerButtons, Note } from './parts';

function Club({ club }) {
    if (!club) return <span className="attendance-club">TBD</span>;
    return (
        <Link className="attendance-club" to={`/teams/${club.id}`}>
            <span className="attendance-dot" style={{ background: resolveTeamColor(club.color) }} />{club.name}
        </Link>
    );
}

/** The first thing on the dashboard, so a player who opens it on a phone sees the question at once. */
export default function NextGame({ title, game, saving, result, onAnswer }) {
    const mine = game.home?.id === game.teamId ? game.home : game.away;
    const note = playerNote(game, result);
    const asking = game.open && !game.reply && !game.suspension;
    const count = <><strong>{game.going}</strong> {mine?.name} going</>;
    const when = [fmtGameDate(game.startsAt, { weekday: 'short', month: 'short', day: 'numeric' }), fmtGameTime(game.startsAt), game.rink];
    return (
        <section id="next-game" className={`attendance-next${asking ? ' attendance-next--asking' : ''}`} aria-label={title}>
            <div className="attendance-next-game">
                <h2 className="attendance-title">{title}</h2>
                <div className="attendance-matchup"><Club club={game.home} /><span className="attendance-vs">vs</span><Club club={game.away} /></div>
                <div className="attendance-when">{when.filter(Boolean).join(' · ')}</div>
            </div>
            <div className="attendance-next-answer">
                {note && <Note {...note} />}
                {game.open ? <>
                    <div className="attendance-ask">
                        <span className="attendance-question">{question(game)}</span>
                        <span className="attendance-count">{count}</span>
                    </div>
                    <AnswerButtons size="card" label={`Your answer for ${longNight(game.gameNight)}`} reply={game.reply} saving={saving}
                        retry={result?.choice} suspended={!!game.suspension} onAnswer={choice => onAnswer(game, choice)} />
                </> : <div className="attendance-count">{count}</div>}
                <div className="attendance-next-foot">
                    <span>{!game.open || game.suspension ? '' : game.reply ? 'You can switch until the game starts.' : 'One tap saves it.'}</span>
                    <Link className="attendance-link" to={`/game/${game.gameId}/preview`}
                        state={{ from: '/dashboard', backLabel: 'Dashboard', fromTeamId: game.teamId }}>Preview</Link>
                </div>
            </div>
        </section>
    );
}
