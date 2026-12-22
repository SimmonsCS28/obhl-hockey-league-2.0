#!/usr/bin/env python3
"""Exercise attendance through the local gateway. Game service must be running too, for the penalties.

Everything it touches is its own: two leagues, their teams, players, games, accounts and settings, made at
the start and removed at the end. It then compares every table with how it started, also after a check that
fails partway. A run that is killed leaves only its own rows, and the next run removes them.
"""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path
from types import SimpleNamespace
import json
import os
import runpy
import secrets
import subprocess
import time

call = runpy.run_path(str(Path(__file__).with_name('check-multi-league.py')))['call']
DOCKER = os.environ.get('OBHL_DOCKER_BIN', 'docker')
CONTAINER = 'obhl-multileague-postgres'
PSQL = [DOCKER, 'exec', '-i', CONTAINER, 'psql', '-XqtA', '-U', 'obhl_admin', '-d', 'obhl_db', '-v', 'ON_ERROR_STOP=1']

DONE = '--done--'
shared = None

SESSION = 'attendance-check'
DOMAIN = '@attendance-check.test'
LEAGUES = "('ATT1','ATT2')"
SWITCHES = "('attendance_league_ATT1','attendance_league_ATT2')"
SEASONS = f"(SELECT s.id FROM seasons s JOIN calendar_sessions c ON c.id=s.session_id WHERE c.code='{SESSION}')"
MEMBERS = f'(SELECT id FROM league_memberships WHERE season_id IN {SEASONS})'
ACCOUNTS = f"(SELECT id FROM users WHERE email LIKE '%{DOMAIN}')"

BUILD = f"""
BEGIN;
INSERT INTO league_definitions(code,name) VALUES('ATT1','Attendance check 1'),('ATT2','Attendance check 2');
INSERT INTO calendar_sessions(code,name,start_date,end_date)
    VALUES('{SESSION}','Attendance check',current_date-30,current_date+60);
INSERT INTO seasons(name,start_date,end_date,status,is_active,type,session_id,league_definition_id)
    SELECT 'Attendance check '||l.code,c.start_date,c.end_date,'active',true,'LEAGUE',c.id,l.id
    FROM calendar_sessions c,league_definitions l WHERE c.code='{SESSION}' AND l.code IN {LEAGUES};
INSERT INTO teams(name,abbreviation,season_id,eliminated)
    SELECT 'Attendance '||n,'AT'||n,s.id,false FROM seasons s JOIN league_definitions l ON l.id=s.league_definition_id,
    generate_series(1,2) n WHERE s.id IN {SEASONS};
INSERT INTO users(username,email,password_hash,role,is_active,first_name,last_name,must_change_password)
    SELECT 'attendance.'||x,x||'{DOMAIN}',crypt('%s',gen_salt('bf',4)),CASE x WHEN 'admin' THEN 'ADMIN' ELSE 'USER' END,
    true,'Demo',initcap(x),false FROM unnest(ARRAY['skater','manager','rival','outsider','admin']) x;
INSERT INTO user_roles(user_id,role_id) SELECT u.id,r.id FROM users u JOIN roles r ON r.name=u.role WHERE u.id IN {ACCOUNTS};
-- Team 1 in the first league has eight skaters and a goalie. The manager plays goal in the second league.
INSERT INTO players(team_id,season_id,first_name,last_name,position,email,is_active,is_gm,is_ref)
    SELECT t.id,t.season_id,'Demo',initcap(x.who),x.position,x.who||'{DOMAIN}',true,false,false
    FROM (VALUES('ATT1','AT1','skater','F'),('ATT1','AT1','manager','D'),('ATT1','AT1','three','F'),('ATT1','AT1','four','F'),
        ('ATT1','AT1','five','F'),('ATT1','AT1','six','D'),('ATT1','AT1','seven','D'),('ATT1','AT1','eight','D'),
        ('ATT1','AT1','goalie','G'),('ATT1','AT2','rival','F'),('ATT1','AT2','away','F'),
        ('ATT2','AT1','outsider','F'),('ATT2','AT1','manager','G')) x(league,team,who,position)
    JOIN league_definitions l ON l.code=x.league JOIN seasons s ON s.league_definition_id=l.id AND s.id IN {SEASONS}
    JOIN teams t ON t.season_id=s.id AND t.abbreviation=x.team;
UPDATE teams t SET gm_id=r.id FROM players r WHERE r.team_id=t.id AND t.season_id IN {SEASONS}
    AND r.email IN ('manager{DOMAIN}','rival{DOMAIN}','outsider{DOMAIN}') AND r.position<>'G';
-- The first league has played one game and has two to come. The second has one to come.
INSERT INTO games(season_id,home_team_id,away_team_id,game_date,status)
    SELECT h.season_id,h.id,a.id,(now() AT TIME ZONE 'UTC')+x.days*interval '1 day',x.status
    FROM (VALUES('ATT1',-1,'completed'),('ATT1',2,'scheduled'),('ATT1',9,'scheduled'),('ATT2',2,'scheduled')) x(league,days,status)
    JOIN league_definitions l ON l.code=x.league JOIN seasons s ON s.league_definition_id=l.id AND s.id IN {SEASONS}
    JOIN teams h ON h.season_id=s.id AND h.abbreviation='AT1' JOIN teams a ON a.season_id=s.id AND a.abbreviation='AT2';
COMMIT;
"""

REMOVE = f"""
BEGIN;
DELETE FROM app_settings WHERE setting_key IN {SWITCHES};
DELETE FROM games WHERE season_id IN {SEASONS};
DELETE FROM players WHERE season_id IN {SEASONS};
DELETE FROM teams WHERE season_id IN {SEASONS};
DELETE FROM membership_audit WHERE membership_id IN {MEMBERS};
DELETE FROM membership_roles WHERE membership_id IN {MEMBERS};
DELETE FROM league_memberships WHERE season_id IN {SEASONS};
DELETE FROM seasons WHERE id IN {SEASONS};
DELETE FROM calendar_sessions WHERE code='{SESSION}';
DELETE FROM league_definitions WHERE code IN {LEAGUES};
DELETE FROM user_roles WHERE user_id IN {ACCOUNTS};
DELETE FROM users WHERE email LIKE '%{DOMAIN}';
DELETE FROM people WHERE email_lower LIKE '%{DOMAIN}';
COMMIT;
"""

# One line per table: its name and a fingerprint of every row in it.
TABLES = """
SELECT table_name||' '||(xpath('//h/text()',query_to_xml(format(
    'SELECT count(*)||'':''||coalesce(md5(string_agg(t::text,chr(10) ORDER BY t::text)),'''') AS h FROM %I t',table_name),
    false,true,'')))[1] FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY 1
"""


class Session:
    """One open psql. Starting a new one for each statement would take most of the run. An error ends it."""

    def __init__(self):
        self.psql = subprocess.Popen(PSQL, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                     text=True, encoding='utf-8')

    def run(self, statement):
        self.psql.stdin.write(f'{statement};\n\\echo {DONE}\n')
        self.psql.stdin.flush()
        lines = []
        for line in self.psql.stdout:
            if line.strip() == DONE:
                return '\n'.join(lines).strip()
            lines.append(line.rstrip())
        self.close()
        raise AssertionError('\n'.join(lines) or 'The database session ended')

    def close(self):
        self.psql.communicate(timeout=20)


def sql(statement):
    global shared
    if shared is None or shared.psql.poll() is not None:
        shared = Session()
    return shared.run(statement)


def expect(path, token=None, method='GET', data=None, status=200):
    actual, body = call(path, token, method=method, data=data)
    assert actual == status, (method, path, actual, status, body)
    return body


@contextmanager
def disposable():
    """Leagues, people and games made for one run. Whatever happens inside, nothing else in the database changes."""
    sql(REMOVE)
    before = sql(TABLES).splitlines()
    try:
        yield build()
    finally:
        sql(REMOVE)
        changed = set(before) ^ set(sql(TABLES).splitlines())
        assert not changed, ('Tables that did not return to how they started', sorted({row.split()[0] for row in changed}))


def build():
    password = secrets.token_urlsafe(18)
    sql(BUILD.replace('%s', password))
    x = SimpleNamespace(**json.loads(sql(f"""SELECT json_build_object(
        'players',(SELECT json_object_agg(l.code||' '||split_part(r.email,'@',1),r.id) FROM players r JOIN seasons s ON s.id=r.season_id
            JOIN league_definitions l ON l.id=s.league_definition_id WHERE s.id IN {SEASONS}),
        'teams',(SELECT json_object_agg(l.code||' '||t.abbreviation,t.id) FROM teams t JOIN seasons s ON s.id=t.season_id
            JOIN league_definitions l ON l.id=s.league_definition_id WHERE s.id IN {SEASONS}),
        'games',(SELECT json_object_agg(l.code,ids) FROM (SELECT season_id,json_agg(id ORDER BY game_date) AS ids FROM games
            GROUP BY 1) g JOIN seasons s ON s.id=g.season_id JOIN league_definitions l ON l.id=s.league_definition_id WHERE s.id IN {SEASONS}),
        'season',(SELECT s.id FROM seasons s JOIN league_definitions l ON l.id=s.league_definition_id WHERE l.code='ATT1' AND s.id IN {SEASONS}),
        'account',(SELECT id FROM users WHERE username='attendance.skater'))""")))
    for who in ('skater', 'manager', 'rival', 'outsider', 'admin'):
        setattr(x, who, expect('/auth/login', method='POST', data={
            'usernameOrEmail': f'attendance.{who}', 'password': password})['token'])
    x.player, x.gm, x.rival_gm = (x.players[f'ATT1 {who}'] for who in ('skater', 'manager', 'rival'))
    x.team, x.opponent = x.teams['ATT1 AT1'], x.teams['ATT1 AT2']
    x.last, x.game, x.following = x.games['ATT1']
    x.mine, x.ours, x.theirs = (f'/attendance/games/{x.game}/{rest}' for rest in ('me', f'teams/{x.team}', f'teams/{x.opponent}'))
    return x


def own(x, game=None):
    return next((g for g in expect('/attendance/mine', x.skater) if g['gameId'] == (game or x.game)), None)


def listed(view, who):
    return next((s for s in view['skaters'] if s['playerId'] == who), None)


def night(game):
    """The night a page shows when it is opened now."""
    return sql(f"SELECT (game_date AT TIME ZONE 'UTC' AT TIME ZONE 'America/Chicago')::date FROM games WHERE id={game}")


def tap(x, reply, shown=None, by=None, who=None, status=200, game=None):
    """The skater answers, or a manager answers for someone. The page shows today's schedule unless told otherwise."""
    game = game or x.game
    path = f'/attendance/games/{game}/' + (f'teams/{x.team}/players/{who or x.player}' if by else 'me')
    return expect(path, by or x.skater, 'PUT', {'reply': reply, 'gameNight': shown or night(game)}, status)


def move(x, days, clock):
    sql(f"""UPDATE games SET game_date=((((now() AT TIME ZONE 'America/Chicago')::date+{days})+time '{clock}')
        AT TIME ZONE 'America/Chicago') AT TIME ZONE 'UTC' WHERE id={x.game}""")


def saved(x):
    return sql(f'SELECT reply,game_night,answered_via,updated_at FROM game_attendance WHERE game_id={x.game} AND player_id={x.player}')


def going(x, game=None):
    return expect(f'/attendance/games/{game or x.game}/teams/{x.team}', x.manager)['team']['going']


def check_switches(x):
    """Off until a league is switched on, and one league's switch does not open another."""
    page = night(x.game)
    assert expect('/attendance/mine', x.skater) == []
    tap(x, 'GOING', page, status=404)
    sql("INSERT INTO app_settings(setting_key,setting_value) VALUES('attendance_league_ATT2','on')")
    expect(x.ours, x.manager, status=404)
    sql("INSERT INTO app_settings(setting_key,setting_value) VALUES('attendance_league_ATT1','on')")
    assert own(x) == {'gameId': x.game, 'teamId': x.team, 'gameNight': page, 'open': True, 'suspended': False,
                      'reply': None, 'going': 0, 'needed': 7}


def check_who(x):
    """A skater answers for themselves. A manager sees names for their own team, and a number for the other."""
    assert tap(x, 'GOING')['going'] == 1 and own(x)['reply'] == 'GOING'
    first = saved(x)
    tap(x, 'GOING')
    assert saved(x) == first, 'Repeating an answer must not save it again'
    answer = {'reply': 'OUT', 'gameNight': night(x.game)}
    expect(x.mine, None, 'PUT', answer, 401)
    expect(x.mine, x.outsider, 'PUT', answer, 403)
    other = x.games['ATT2'][0]
    expect(f'/attendance/games/{other}/me', x.manager, 'PUT', {**answer, 'gameNight': night(other)}, 403)  # a goalie there
    assert all(g['gameId'] != other for g in expect('/attendance/mine', x.manager))
    for bad in ({}, {'reply': 'OUT'}, {'gameNight': answer['gameNight']}, {**answer, 'reply': 'MAYBE'}):
        expect(x.mine, x.skater, 'PUT', bad, 400)
        expect(f'{x.ours}/players/{x.player}', x.manager, 'PUT', bad, 400)

    for token in (x.skater, x.rival, x.outsider):
        expect(x.ours, token, status=403)
        tap(x, 'OUT', by=token, status=403)
    view = expect(x.ours, x.manager)
    assert (view['team']['going'], view['opponent']['going'], len(view['skaters']), view['needed']) == (1, 0, 8, 7)
    assert view['gameNight'] == night(x.game) and listed(view, x.players['ATT1 goalie']) is None
    other = expect(x.theirs, x.rival)
    assert other['opponent']['going'] == 1 and listed(other, x.player) is None
    assert expect(x.ours, x.admin)['team']['going'] == 1

    # The latest answer wins, whoever gave it.
    view = tap(x, 'OUT', by=x.manager)
    assert view['team']['going'] == 0 and listed(view, x.player)['answeredVia'] == 'GM'
    tap(x, 'GOING')
    assert listed(expect(x.ours, x.manager), x.player)['answeredVia'] == 'PLAYER'
    view = tap(x, 'GOING', by=x.manager, who=x.gm)
    assert view['team']['going'] == 2 and listed(view, x.gm)['answeredVia'] == 'PLAYER'
    tap(x, 'OUT', by=x.manager, who=x.rival_gm, status=403)


def check_roster(x):
    """Only people on the team now are counted. An old answer returns with them."""
    def gone():
        assert going(x) == 1 and listed(expect(x.ours, x.manager), x.player) is None

    sql(f'UPDATE players SET team_id={x.opponent} WHERE id={x.player}')
    gone()
    assert listed(expect(x.theirs, x.rival), x.player)['reply'] is None
    sql(f'UPDATE players SET team_id={x.team} WHERE id={x.player}')
    assert going(x) == 2
    sql(f'UPDATE players SET is_active=false WHERE id={x.player}')
    gone()
    assert own(x) is None
    tap(x, 'OUT', status=403)
    sql(f'UPDATE players SET is_active=true WHERE id={x.player}')

    # Off the team in the membership editor, but still active as a scorekeeper. The player row stays as it was.
    editor = f'/users/{x.account}/memberships/{x.season}'
    before = saved(x)
    expect(editor, x.admin, 'PUT', {'status': 'active', 'roles': ['SCOREKEEPER'], 'teamIds': []})
    assert sql(f'SELECT team_id,is_active FROM players WHERE id={x.player}') == f'{x.team}|t'
    gone()
    assert expect(x.theirs, x.rival)['opponent']['going'] == 1 and own(x) is None
    tap(x, 'OUT', status=403)
    tap(x, 'OUT', by=x.manager, status=403)
    assert saved(x) == before
    expect(editor, x.admin, 'PUT', {'status': 'active', 'roles': ['PLAYER'], 'teamIds': [x.team]})
    assert going(x) == 2 and own(x)['reply'] == 'GOING'


def check_moved(x):
    """A page opened before the game moved cannot answer for the new night. A new time the same night is fine."""
    move(x, 2, '19:00')
    page = own(x)['gameNight']
    tap(x, 'OUT', page)
    move(x, 2, '21:45')
    assert own(x)['reply'] == 'OUT', 'The same night keeps the answer'
    tap(x, 'GOING', page)
    before = saved(x)
    move(x, 5, '19:00')
    assert own(x)['reply'] is None and going(x) == 0, 'A new night asks again'
    for body in (tap(x, 'GOING', page, status=409), tap(x, 'OUT', page, by=x.manager, status=409)):
        assert body['reply'] is None and body['open'] and body['gameNight'] == night(x.game) != page
    assert saved(x) == before and going(x) == 0
    # Someone else already answered for the new night. The old page must not look as if it did.
    tap(x, 'GOING', by=x.manager)
    assert tap(x, 'GOING', page, status=409)['reply'] == 'GOING'
    assert tap(x, 'OUT')['reply'] == 'OUT'
    move(x, 2, '19:00')


def check_suspension(x):
    """A suspended skater is not one of the seven. The suspension covers one game."""
    for who in ('skater', 'manager', 'three', 'four', 'five', 'six', 'seven'):
        for game in (x.game, x.following):
            tap(x, 'GOING', by=x.manager, who=x.players[f'ATT1 {who}'], game=game)
    assert (going(x), going(x, x.following)) == (7, 7)
    sql(f"""INSERT INTO penalty_tracking(player_id,game_id,penalty_count,is_ejected,is_suspended_next_game)
        VALUES({x.player},{x.last},2,true,true)""")
    view = expect(x.ours, x.manager)
    assert view['team']['going'] == 6 and listed(view, x.player)['suspended'] and listed(view, x.player)['reply'] == 'GOING'
    assert sum(s['suspended'] for s in view['skaters']) == 1 and expect(x.theirs, x.rival)['opponent']['going'] == 6
    assert (own(x)['suspended'], own(x)['going']) == (True, 6)
    assert (own(x, x.following)['suspended'], own(x, x.following)['going'], going(x, x.following)) == (False, 7, 7)
    # They sit out the next game that is played. A postponed one does not use the suspension up.
    sql(f"UPDATE games SET status='postponed' WHERE id={x.game}")
    assert own(x, x.following)['suspended'] and going(x, x.following) == 6
    sql(f"UPDATE games SET status='scheduled' WHERE id={x.game}")
    assert (going(x), going(x, x.following)) == (6, 7)
    sql(f'DELETE FROM penalty_tracking WHERE player_id={x.player}')
    assert going(x) == 7


def check_scoring(x):
    """Three penalties in live scoring cost the next game. Removing a mistaken one gives it back."""
    game = f'/games/{x.last}'

    def penalize():
        expect(f'{game}/penalties/validate', x.admin, 'POST', {'playerId': x.player, 'teamId': x.team})
        return expect(f'{game}/events', x.admin, 'POST', {
            'gameId': x.last, 'teamId': x.team, 'playerId': x.player, 'eventType': 'penalty', 'period': 1,
            'timeMinutes': 5, 'timeSeconds': 0, 'penaltyMinutes': 3}, 201)['id']

    def seen():
        return own(x)['suspended'], going(x), own(x, x.following)['suspended'], going(x, x.following)

    penalties = [penalize(), penalize()]
    assert seen() == (False, 7, False, 7), seen()
    penalties.append(penalize())
    assert seen() == (True, 6, False, 7), seen()
    expect(f'{game}/events/{penalties[0]}', x.admin, 'DELETE', status=204)
    assert seen() == (False, 7, False, 7), seen()


def check_season_over(x):
    """Cancelling or completing the season closes its games, which all still say scheduled."""
    tap(x, 'GOING')
    before = saved(x)
    for status in ('cancelled', 'completed'):
        sql(f"UPDATE seasons SET status='{status}' WHERE id={x.season}")
        assert expect('/attendance/mine', x.skater) == [] and expect(x.ours, x.manager)['open'] is False
        for body in (tap(x, 'OUT', status=409), tap(x, 'OUT', by=x.manager, status=409)):
            assert body['reply'] == 'GOING' and body['open'] is False
        assert saved(x) == before
    sql(f"UPDATE seasons SET status='active' WHERE id={x.season}")
    assert own(x)['open']


@contextmanager
def holding(statement):
    """Leave a change uncommitted in another session, as if someone else got there first."""
    other = Session()
    try:
        other.run(f'BEGIN; {statement}')
        yield
        other.run('COMMIT')
    finally:
        other.close()


def queued():
    """Wait until an answer is really stuck behind the other session."""
    for _ in range(50):
        if sql("SELECT count(*) FROM pg_stat_activity WHERE datname='obhl_db' AND wait_event_type='Lock'") == '1':
            return
        time.sleep(0.1)
    raise AssertionError('The answer did not wait for the other change')


def check_race(x):
    """The game is postponed, moved or called off while an answer waits. The answer must see that."""
    tap(x, 'OUT')
    before, page = saved(x), night(x.game)
    postpone = f"UPDATE games SET status='postponed' WHERE id={x.game}"
    changes = {
        postpone: f"UPDATE games SET status='scheduled' WHERE id={x.game}",
        f"UPDATE games SET game_date=game_date+interval '3 days' WHERE id={x.game}":
            f"UPDATE games SET game_date=game_date-interval '3 days' WHERE id={x.game}",
        f"UPDATE seasons SET status='cancelled' WHERE id={x.season}": f"UPDATE seasons SET status='active' WHERE id={x.season}"}
    with ThreadPoolExecutor(1) as pool:
        for change, undo in changes.items():
            # The answer waits behind another answer for the same skater, and the change lands meanwhile.
            with holding(f'SELECT id FROM players WHERE id={x.player} FOR UPDATE'):
                answer = pool.submit(tap, x, 'GOING', page, None, None, 409)
                queued()
                sql(f"BEGIN; SET LOCAL lock_timeout='5s'; {change}; COMMIT")
                assert not answer.done()
            answer.result(20)
            assert saved(x) == before, change
            sql(undo)
            # The change is made but not yet committed when the answer arrives.
            with holding(change):
                answer = pool.submit(tap, x, 'GOING', page, None, None, 409)
                queued()
            answer.result(20)
            assert saved(x) == before, change
            sql(undo)
    # One skater's answer in progress does not hold up another's.
    with holding(f'SELECT id FROM games WHERE id={x.game} FOR SHARE'):
        assert tap(x, 'GOING')['reply'] == 'GOING'


def check_taps(x):
    """Rapid taps from two people leave one row and no errors."""
    page = night(x.game)

    def one(i):
        path, token = (x.mine, x.skater) if i % 2 else (f'{x.ours}/players/{x.player}', x.manager)
        return call(path, token, method='PUT', data={'reply': 'GOING' if i % 3 else 'OUT', 'gameNight': page})[0]
    with ThreadPoolExecutor(12) as pool:
        assert set(pool.map(one, range(60))) == {200}
    assert sql(f'SELECT count(*) FROM game_attendance WHERE game_id={x.game} AND player_id={x.player}') == '1'


def check_late(x):
    """A page left open past the start is told what stands. Postponed games are closed too."""
    sql(f"UPDATE games SET game_date=(now() AT TIME ZONE 'UTC')+interval '4 seconds' WHERE id={x.game}")
    tap(x, 'GOING')
    time.sleep(4.5)
    for body in (tap(x, 'OUT', status=409), tap(x, 'OUT', by=x.manager, status=409)):
        assert body['reply'] == 'GOING' and body['open'] is False
    tap(x, 'GOING')
    tap(x, 'OUT', by=x.rival, status=403)
    move(x, 1, '19:00')
    sql(f"UPDATE games SET status='postponed' WHERE id={x.game}")
    assert tap(x, 'GOING', status=409)['reply'] is None
    # Removing a game takes its answers with it.
    assert sql(f'DELETE FROM games WHERE id={x.game}; SELECT count(*) FROM game_attendance WHERE game_id={x.game}') == '0'


CHECKS = (check_switches, check_who, check_roster, check_moved, check_suspension, check_scoring, check_season_over, check_race, check_taps, check_late)


class Planned(Exception):
    pass


def main():
    label = subprocess.run([DOCKER, 'inspect', '--format', '{{index .Config.Labels "obhl.test"}}', CONTAINER],
                           capture_output=True, text=True).stdout.strip()
    assert label == 'multi-league', 'Local fixture container label missing'
    with disposable() as x:
        for check in CHECKS:
            check(x)
            print('PASS:', check.__doc__.splitlines()[0])
    try:
        with disposable() as x:
            for check in (check_switches, check_who):
                check(x)
            raise Planned
    except Planned:
        print('PASS: Every table is as it was before the run, also after a check that failed partway.')


if __name__ == '__main__':
    main()
