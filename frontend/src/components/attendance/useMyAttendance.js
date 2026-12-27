import { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../../services/api';
import { refusal } from '../../utils/attendance';
import useOnReturn from './useOnReturn';

/**
 * The signed-in skater's own games and answers, in every league where attendance is on. A league
 * that is off has no games here, so its games look the way they always have.
 */
export default function useMyAttendance() {
    const [games, setGames] = useState([]);
    const [failed, setFailed] = useState(false);
    const [saving, setSaving] = useState({});   // game id -> the answer on its way
    const [results, setResults] = useState({}); // game id -> why the last tap was not saved
    const [saves, setSaves] = useState(0);

    const load = useCallback(() => api.getMyAttendance().then(list => {
        setGames(list);
        setFailed(false);
        return list;
    }), []);
    // A full refresh also clears what was said about earlier taps.
    const reload = useCallback(() => { load().then(() => setResults({}), () => setFailed(true)); }, [load]);
    useEffect(() => { reload(); }, [reload]);
    useOnReturn(reload);

    const replace = game => setGames(list => list.map(g => g.gameId === game.gameId ? game : g));

    async function save(game, choice) {
        try {
            replace(await api.saveMyAttendance(game.gameId, { reply: choice, gameNight: game.gameNight }));
            return null;
        } catch (error) {
            if (error.status === 409 && error.body?.gameNight) {
                const { reply, gameNight, open, suspension } = error.body;
                const kind = refusal(error.body, game.gameNight);
                replace({ ...game, reply, gameNight, open, suspension, movedFrom: null });
                // The new night has its own start time.
                if (kind === 'moved') await load().catch(() => {});
                // The buttons already say why someone suspended can't be Going.
                return kind === 'suspended' ? null : { kind };
            }
            // It may have been saved before the connection dropped, so look before saying it was not.
            const now = (await load().catch(() => null))?.find(g => g.gameId === game.gameId);
            return now?.reply === choice ? null : { kind: 'failed', choice };
        }
    }

    async function answer(game, choice) {
        const id = game.gameId;
        if (saving[id] || game.reply === choice) return;
        setSaving(all => ({ ...all, [id]: choice }));
        const result = await save(game, choice);
        setResults(all => ({ ...all, [id]: result }));
        setSaving(all => ({ ...all, [id]: null }));
        if (!result) setSaves(n => n + 1);
    }

    const byGame = useMemo(() => new Map(games.map(g => [g.gameId, g])), [games]);
    return { games, byGame, failed, reload, answer, saving, results, saves };
}
