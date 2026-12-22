#!/usr/bin/env python3
"""Exercise attendance through the local gateway on the fictional fixture, then put the fixture back."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import os
import runpy
import subprocess
import time

call = runpy.run_path(str(Path(__file__).with_name('check-multi-league.py')))['call']
DOCKER = os.environ.get('OBHL_DOCKER_BIN', 'docker')
CONTAINER = 'obhl-multileague-postgres'


def sql(statement):
    result = subprocess.run(
        [DOCKER, 'exec', '-i', CONTAINER, 'psql', '-XqtA', '-U', 'obhl_admin', '-d', 'obhl_db', '-v', 'ON_ERROR_STOP=1'],
        input=statement, capture_output=True, text=True, encoding='utf-8')
    assert result.returncode == 0, result.stderr
    return result.stdout.strip()


def expect(path, token=None, method='GET', data=None, status=200):
    actual, body = call(path, token, method=method, data=data)
    assert actual == status, (method, path, actual, status, body)
    return body


def login(username):
    return expect('/auth/login', method='POST', data={
        'usernameOrEmail': username, 'password': 'LocalHockey!26'})['token']


def main():
    label = subprocess.run([DOCKER, 'inspect', '--format', '{{index .Config.Labels "obhl.test"}}', CONTAINER],
                           capture_output=True, text=True).stdout.strip()
    assert label == 'multi-league', 'Local fixture container label missing'

    skater, manager, rival, outsider, admin = map(
        login, ('demo.c', 'demo.multi', 'demo.coordinator', 'demo.d', 'demo.admin'))

    def registration(username, league):
        return sql(f"""SELECT r.id FROM players r JOIN people p ON p.id=r.person_id JOIN users u ON u.id=p.user_id
            JOIN seasons s ON s.id=r.season_id WHERE u.username='{username}' AND s.name LIKE 'Demo Winter%· {league}'""")

    player, gm, rival_gm, d_gm = (registration(*who) for who in (
        ('demo.c', 'C'), ('demo.multi', 'C'), ('demo.coordinator', 'C'), ('demo.d', 'D')))
    team = sql(f'SELECT team_id FROM players WHERE id={player}')
    game, opponent, played, status = sql(f"""SELECT id,home_team_id+away_team_id-{team},game_date,status FROM games
        WHERE status='scheduled' AND {team} IN (home_team_id,away_team_id) ORDER BY id LIMIT 1""").split('|')
    d_team = sql(f'SELECT team_id FROM players WHERE id={d_gm}')
    d_game = sql(f"SELECT id FROM games WHERE status='scheduled' AND {d_team} IN (home_team_id,away_team_id) LIMIT 1")
    mine, ours, theirs = (f'/attendance/games/{game}/{rest}' for rest in ('me', f'teams/{team}', f'teams/{opponent}'))
    going, out = {'reply': 'GOING'}, {'reply': 'OUT'}

    def own():
        return next((g for g in expect('/attendance/mine', skater) if str(g['gameId']) == game), None)

    def listed(view, who=player):
        return next(s for s in view['skaters'] if str(s['playerId']) == who)

    def move(when):
        sql(f"UPDATE games SET game_date={when} WHERE id={game}")

    evening = "((((now() AT TIME ZONE 'America/Chicago')::date+{})+time '{}') AT TIME ZONE 'America/Chicago') AT TIME ZONE 'UTC'"
    try:
        sql(f"""UPDATE players SET team_id={opponent} WHERE id={rival_gm};
            UPDATE teams SET gm_id={gm} WHERE id={team}; UPDATE teams SET gm_id={rival_gm} WHERE id={opponent};
            UPDATE teams SET gm_id={d_gm} WHERE id={d_team}""")
        move(evening.format(1, '19:00'))

        # Off until a league is switched on, and one league's switch does not open another.
        assert expect('/attendance/mine', skater) == []
        expect(mine, skater, 'PUT', going, 404)
        sql("INSERT INTO app_settings(setting_key,setting_value) VALUES('attendance_league_D','on')")
        expect(ours, manager, status=404)
        sql("INSERT INTO app_settings(setting_key,setting_value) VALUES('attendance_league_C','on')")
        assert own() == {'gameId': int(game), 'teamId': int(team), 'open': True, 'reply': None, 'going': 0, 'needed': 7}

        # A skater answers for themselves, and only for a team they skate on.
        assert expect(mine, skater, 'PUT', going)['going'] == 1
        assert own()['reply'] == 'GOING'
        saved = sql(f'SELECT updated_at FROM game_attendance WHERE player_id={player}')
        expect(mine, skater, 'PUT', going)
        assert saved == sql(f'SELECT updated_at FROM game_attendance WHERE player_id={player}')
        expect(mine, None, 'PUT', out, 401)
        expect(mine, outsider, 'PUT', going, 403)
        expect(f'/attendance/games/{d_game}/me', manager, 'PUT', going, 403)  # a goalie in D
        assert all(g['teamId'] != int(d_team) for g in expect('/attendance/mine', manager))

        # Names are for that team's manager. The opponent gets a number.
        for token in (skater, rival, outsider):
            expect(ours, token, status=403)
            expect(f'{ours}/players/{player}', token, 'PUT', out, 403)
        view = expect(ours, manager)
        assert (view['team']['going'], view['opponent']['going']) == (1, 0)
        roster = sql(f"SELECT count(*) FROM players WHERE team_id={team} AND is_active AND position<>'G'")
        assert len(view['skaters']) == int(roster) and view['needed'] == 7
        other = expect(theirs, rival)
        assert other['opponent']['going'] == 1 and all(str(s['playerId']) != player for s in other['skaters'])
        assert expect(ours, admin)['team']['going'] == 1

        # The latest answer wins, whoever gave it.
        view = expect(f'{ours}/players/{player}', manager, 'PUT', out)
        assert view['team']['going'] == 0 and listed(view)['answeredVia'] == 'GM'
        expect(mine, skater, 'PUT', going)
        assert listed(expect(ours, manager))['answeredVia'] == 'PLAYER'
        view = expect(f'{ours}/players/{gm}', manager, 'PUT', going)
        assert view['team']['going'] == 2 and listed(view, gm)['answeredVia'] == 'PLAYER'
        expect(f'{ours}/players/{rival_gm}', manager, 'PUT', out, 403)
        expect(mine, skater, 'PUT', {}, 400)

        # Traded to the opponent: gone from one list, unanswered on the other. The old answer returns with them.
        sql(f'UPDATE players SET team_id={opponent} WHERE id={player}')
        assert expect(ours, manager)['team']['going'] == 1
        assert listed(expect(theirs, rival))['reply'] is None
        sql(f'UPDATE players SET team_id={team} WHERE id={player}')
        assert expect(ours, manager)['team']['going'] == 2
        sql(f'UPDATE players SET is_active=false WHERE id={player}')
        assert expect(ours, manager)['team']['going'] == 1 and own() is None
        expect(mine, skater, 'PUT', out, 403)
        sql(f'UPDATE players SET is_active=true WHERE id={player}')

        # A new time the same night keeps answers. A new night asks again.
        move(evening.format(1, '21:45'))
        assert own()['reply'] == 'GOING'
        move(evening.format(2, '19:00'))
        assert own()['reply'] is None and expect(ours, manager)['team']['going'] == 0
        assert expect(mine, skater, 'PUT', out)['reply'] == 'OUT'

        # Rapid taps from two people leave one row and no errors.
        def tap(i):
            path, token = (mine, skater) if i % 2 else (f'{ours}/players/{player}', manager)
            return call(path, token, method='PUT', data=going if i % 3 else out)[0]
        with ThreadPoolExecutor(12) as pool:
            assert set(pool.map(tap, range(60))) == {200}
        assert sql(f'SELECT count(*) FROM game_attendance WHERE game_id={game} AND player_id={player}') == '1'

        # A page left open past the start is told what stands. Postponed games are closed too.
        move("(now() AT TIME ZONE 'UTC')+interval '4 seconds'")
        expect(mine, skater, 'PUT', going)
        time.sleep(4.5)
        assert expect(mine, skater, 'PUT', out, 409)['reply'] == 'GOING'
        assert expect(f'{ours}/players/{player}', manager, 'PUT', out, 409)['reply'] == 'GOING'
        expect(mine, skater, 'PUT', going)
        assert own()['open'] is False
        expect(f'{ours}/players/{player}', rival, 'PUT', out, 403)
        move(evening.format(1, '19:00'))
        sql(f"UPDATE games SET status='postponed' WHERE id={game}")
        assert expect(mine, skater, 'PUT', going, 409)['reply'] is None

        # Removing a game takes its answers with it.
        assert sql(f"""BEGIN; DELETE FROM shift_assignments WHERE game_id={game}; DELETE FROM games WHERE id={game};
            SELECT count(*) FROM game_attendance WHERE game_id={game}; ROLLBACK""") == '0'
        print('PASS: per-league switch, own answers, manager answers, opponent headcount only, trades, moved games, '
              'simultaneous taps, late taps and removed games')
    finally:
        sql(f"""DELETE FROM game_attendance WHERE game_id={game};
            DELETE FROM app_settings WHERE setting_key IN ('attendance_league_C','attendance_league_D');
            UPDATE games SET game_date='{played}',status='{status}' WHERE id={game};
            UPDATE teams SET gm_id=NULL WHERE id IN ({team},{opponent},{d_team});
            UPDATE players SET is_active=true,team_id={team} WHERE id IN ({player},{rival_gm})""")


if __name__ == '__main__':
    main()
