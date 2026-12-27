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
SEASONS = f"(SELECT s.id FROM seasons s JOIN calendar_sessions c ON c.id=s.session_id WHERE c.code LIKE '{SESSION}%')"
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
-- Team 1 in the first league has eight skaters and a goalie. The manager plays goal in the second league,
-- and one of the eight skates there too.
INSERT INTO players(team_id,season_id,first_name,last_name,position,email,is_active,is_gm,is_ref)
    SELECT t.id,t.season_id,'Demo',initcap(x.who),x.position,x.who||'{DOMAIN}',true,false,false
    FROM (VALUES('ATT1','AT1','skater','F'),('ATT1','AT1','manager','D'),('ATT1','AT1','three','F'),('ATT1','AT1','four','F'),
        ('ATT1','AT1','five','F'),('ATT1','AT1','six','D'),('ATT1','AT1','seven','D'),('ATT1','AT1','eight','D'),
        ('ATT1','AT1','goalie','G'),('ATT1','AT2','rival','F'),('ATT1','AT2','away','F'),
        ('ATT2','AT1','outsider','F'),('ATT2','AT1','three','F'),('ATT2','AT1','manager','G')) x(league,team,who,position)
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
DELETE FROM calendar_sessions WHERE code LIKE '{SESSION}%';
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


def turn(x, league, on, token=None, status=200):
    """Turn a league on or off as an admin. The answer lists every league as it is now."""
    leagues = expect(f'/attendance/leagues/{league}', token or x.admin, 'PUT', {'on': on}, status)
    if status == 200:
        assert leagues == expect('/attendance/leagues', x.admin)
        assert next(each for each in leagues if each['code'] == league)['on'] is on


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
    page, upcoming = night(x.game), f'/attendance/teams/{x.team}/games'
    assert expect('/attendance/mine', x.skater) == []
    tap(x, 'GOING', page, status=404)
    for token in (x.skater, x.manager, x.outsider):
        expect('/attendance/leagues', token, status=403)
        turn(x, 'ATT1', True, token, 403)
    turn(x, 'ATT1', None, status=400)
    turn(x, 'NOPE', True, status=400)
    turn(x, 'ATT2', True)
    expect(x.ours, x.manager, status=404)
    assert expect(upcoming, x.manager) == {'on': False, 'games': []}
    turn(x, 'ATT1', True)
    mine = own(x)
    assert mine.pop('startsAt').startswith(sql(f"SELECT to_char(game_date,'YYYY-MM-DD\"T\"HH24:MI') FROM games WHERE id={x.game}"))
    assert mine == {'gameId': x.game, 'teamId': x.team, 'league': 'Attendance check 1', 'rink': None,
                    'home': {'id': x.team, 'name': 'Attendance 1', 'color': None},
                    'away': {'id': x.opponent, 'name': 'Attendance 2', 'color': None},
                    'gameNight': page, 'open': True, 'suspension': None, 'reply': None, 'movedFrom': None, 'going': 0, 'needed': 7}
    games = expect(upcoming, x.manager)
    assert games['on'] and [(g['gameId'], g['opponent']) for g in games['games']] == [
        (x.game, 'Attendance 2'), (x.following, 'Attendance 2')], games
    expect(upcoming, x.rival, status=403)
    expect(upcoming, x.skater, status=403)
    # A postponed game leaves the manager's list. One without its opponent yet, as in the playoffs, stays.
    sql(f"UPDATE games SET status='postponed' WHERE id={x.game}; UPDATE games SET away_team_id=NULL WHERE id={x.following}")
    assert [(g['gameId'], g['opponent']) for g in expect(upcoming, x.manager)['games']] == [(x.following, None)]
    assert own(x, x.following)['away'] is None
    sql(f"UPDATE games SET status='scheduled' WHERE id={x.game}; UPDATE games SET away_team_id={x.opponent} WHERE id={x.following}")
    # Turning it off hides it again and keeps the answers.
    tap(x, 'OUT')
    turn(x, 'ATT1', False)
    assert expect(upcoming, x.manager) == {'on': False, 'games': []} and own(x) is None
    turn(x, 'ATT1', True)
    assert own(x)['reply'] == 'OUT'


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
    assert (listed(view, x.player)['position'], listed(view, x.gm)['position']) == ('F', 'D')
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
    assert own(x)['movedFrom'] == page, 'And says which night they answered for'
    for body in (tap(x, 'GOING', page, status=409), tap(x, 'OUT', page, by=x.manager, status=409)):
        assert body['reply'] is None and body['open'] and body['gameNight'] == night(x.game) != page
    assert saved(x) == before and going(x) == 0
    # Someone else already answered for the new night. The old page must not look as if it did.
    tap(x, 'GOING', by=x.manager)
    assert tap(x, 'GOING', page, status=409)['reply'] == 'GOING'
    assert tap(x, 'OUT')['reply'] == 'OUT' and own(x)['movedFrom'] is None
    move(x, 2, '19:00')


def penalize(x, kind='Tripping', minutes=3, who=None, game=None):
    """Save a penalty the way the scoring page does: ask what it will cost, then save it."""
    who, game = who or x.player, game or x.last
    expect(f'/games/{game}/penalties/validate', x.admin, 'POST', {
        'playerId': who, 'teamId': x.team, 'description': kind, 'penaltyMinutes': minutes})
    return game, expect(f'/games/{game}/events', x.admin, 'POST', {
        'gameId': game, 'teamId': x.team, 'playerId': who, 'eventType': 'penalty', 'period': 1, 'timeMinutes': 5,
        'timeSeconds': 0, 'description': kind, 'penaltyMinutes': minutes}, 201)['id']


def remove(x, *penalties):
    for game, penalty in penalties:
        expect(f'/games/{game}/events/{penalty}', x.admin, 'DELETE', status=204)


def out(x, game=None, who=None):
    """Why someone is out of a game, for how many, and which one this is. None when they can play."""
    s = listed(expect(f'/attendance/games/{game or x.game}/teams/{x.team}', x.manager), who or x.player)['suspension']
    return s and (s['reason'], s['games'], s['game'])


def check_suspension(x):
    """A suspended player cannot be marked Going, by themselves or their manager. Lifting it brings the old answer back."""
    for who in ('skater', 'manager', 'three', 'four', 'five', 'six', 'seven'):
        for game in (x.game, x.following):
            tap(x, 'GOING', by=x.manager, who=x.players[f'ATT1 {who}'], game=game)
    assert (going(x), going(x, x.following)) == (7, 7)
    penalties = [penalize(x), penalize(x)]
    assert out(x) is None and going(x) == 7
    penalties.append(penalize(x))
    mine = own(x)
    assert mine['suspension'] == {'reason': 'THREE_PENALTIES', 'night': night(x.last), 'games': 1, 'game': 1}, mine
    assert mine['reply'] is None and mine['going'] == going(x) == 6 and mine['open']
    assert expect(x.theirs, x.rival)['opponent']['going'] == 6
    before = saved(x)
    for body in (tap(x, 'GOING', status=409), tap(x, 'GOING', by=x.manager, status=409)):
        assert body['suspension'] == mine['suspension'] and body['reply'] is None and body['open'], body
        assert 'suspended' in body['error']
    assert saved(x) == before
    # It costs one game, so the one after is open to them.
    assert own(x, x.following)['suspension'] is None and going(x, x.following) == 7
    tap(x, 'GOING', game=x.following)
    # A postponed game does not use the suspension up.
    sql(f"UPDATE games SET status='postponed' WHERE id={x.game}")
    assert out(x) is None and out(x, x.following) == ('THREE_PENALTIES', 1, 1) and going(x, x.following) == 6
    sql(f"UPDATE games SET status='scheduled' WHERE id={x.game}")
    # The third penalty was a mistake.
    remove(x, penalties.pop())
    assert own(x)['suspension'] is None and own(x)['reply'] == 'GOING' and going(x) == 7
    penalties.append(penalize(x))
    assert tap(x, 'OUT')['reply'] == 'OUT', 'They can still say Out'
    remove(x, *penalties)
    assert own(x)['reply'] == 'OUT' and tap(x, 'GOING')['going'] == 7


def check_long_suspensions(x):
    """Longer suspensions cover the right games, in every league or into the next season where the rules say so."""
    three, other, partner = x.players['ATT1 three'], x.games['ATT2'][0], x.teams['ATT2 AT1']

    def elsewhere():
        view = expect(f'/attendance/games/{other}/teams/{partner}', x.outsider)
        return (listed(view, x.players['ATT2 three'])['suspension'] or {}).get('reason')

    def decide(games, who, token=None, status=204):
        expect(f'/suspensions/games/{x.last}/players/{who}', token or x.admin, 'PUT', {'games': games}, status)

    # Two games for a game misconduct.
    first = penalize(x, 'Game Misconduct', 10)
    assert (out(x), out(x, x.following)) == (('GAME_MISCONDUCT', 2, 1), ('GAME_MISCONDUCT', 2, 2))
    tap(x, 'GOING', status=409, game=x.following)

    # Until the hearing for a match penalty, and in the other league too. A game misconduct stays in its own.
    match = penalize(x, 'Match Penalty', 5, three)
    assert out(x, who=three) == out(x, x.following, three) == ('MATCH_PENALTY', None, None)
    assert elsewhere() == 'MATCH_PENALTY'
    for token in (x.manager, x.rival, x.skater, x.outsider):
        decide(0, three, token, 403)
        expect('/suspensions?league=ATT1', token, status=403)
    decide(-1, three, status=400)
    listing = {s['playerId']: s for s in expect('/suspensions?league=ATT1', x.admin)}
    assert set(listing) == {x.player, three} and expect('/suspensions?league=ATT2', x.admin) == []
    assert (listing[three]['games'], listing[three]['over'], listing[three]['decidedByLeague']) == (None, False, False)
    decide(4, x.player)
    ruled = next(s for s in expect('/suspensions?league=ATT1', x.admin) if s['playerId'] == x.player)
    assert (ruled['games'], ruled['ruleGames'], ruled['decidedByLeague']) == (4, 2, True), 'The rules stay on record'
    decide(None, x.player)
    decide(1, three)  # the league's decision
    assert out(x, who=three) == ('MATCH_PENALTY', 1, 1) and out(x, x.following, three) is None and elsewhere() is None
    decide(0, three)
    assert out(x, who=three) is None
    decide(None, three)
    assert out(x, who=three) == ('MATCH_PENALTY', None, None) and elsewhere() == 'MATCH_PENALTY'
    remove(x, match)
    assert out(x, who=three) is None and elsewhere() is None

    # Next season: a new team, and two games. What is left of a suspension is served there.
    coming = json.loads(sql(f"""WITH c AS (INSERT INTO calendar_sessions(code,name,start_date,end_date)
            VALUES('{SESSION}-next','Attendance check next',current_date+70,current_date+160) RETURNING id,start_date,end_date),
        s AS (INSERT INTO seasons(name,start_date,end_date,status,is_active,type,session_id,league_definition_id)
            SELECT 'Attendance check next',c.start_date,c.end_date,'upcoming',false,'LEAGUE',c.id,l.id
            FROM c,league_definitions l WHERE l.code='ATT1' RETURNING id),
        t AS (INSERT INTO teams(name,abbreviation,season_id,eliminated) SELECT 'Attendance next '||n,'AN'||n,s.id,false
            FROM s,generate_series(1,2) n RETURNING id,season_id,abbreviation),
        p AS (INSERT INTO players(team_id,season_id,first_name,last_name,position,email,is_active,is_gm,is_ref)
            SELECT id,season_id,'Demo','Skater','F','skater{DOMAIN}',true,false,false FROM t WHERE abbreviation='AN1'),
        g AS (INSERT INTO games(season_id,home_team_id,away_team_id,game_date,status)
            SELECT a.season_id,a.id,b.id,(now() AT TIME ZONE 'UTC')+n*interval '40 days','scheduled'
            FROM t a,t b,generate_series(2,3) n WHERE a.abbreviation='AN1' AND b.abbreviation='AN2' RETURNING id,game_date)
        SELECT json_agg(id ORDER BY game_date) FROM g"""))
    assert [own(x, g)['suspension'] for g in coming] == [None, None]
    decide(3, x.player)
    assert own(x, coming[0])['suspension'] == {'reason': 'GAME_MISCONDUCT', 'night': night(x.last), 'games': 3, 'game': 3}
    assert own(x, coming[1])['suspension'] is None
    decide(None, x.player)

    # A second suspension of this kind removes them for the season, but not from the next one.
    earlier = int(sql(f"""INSERT INTO games(season_id,home_team_id,away_team_id,game_date,status)
        VALUES({x.season},{x.team},{x.opponent},(now() AT TIME ZONE 'UTC')-interval '8 days','completed') RETURNING id"""))
    penalize(x, 'Game Misconduct', 10, game=earlier)
    assert out(x) == out(x, x.following) == ('SECOND_SUSPENSION', None, None)
    assert own(x, coming[0])['suspension'] is None
    # Fighting keeps them out of both.
    fight = penalize(x, 'Fighting', 6)
    assert out(x)[0] == own(x, coming[1])['suspension']['reason'] == 'FIGHTING'
    remove(x, fight, first)
    sql(f'DELETE FROM games WHERE id={earlier}')
    assert out(x) is None and going(x) == 7


def check_season_over(x):
    """Cancelling or completing the season closes its games, which all still say scheduled."""
    tap(x, 'GOING')
    before = saved(x)
    for status in ('cancelled', 'completed'):
        sql(f"UPDATE seasons SET status='{status}' WHERE id={x.season}")
        assert x.team not in [g['teamId'] for g in expect('/attendance/mine', x.skater)]
        assert expect(x.ours, x.manager)['open'] is False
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
    # The manager can still see who said what tonight, for a game that began just now.
    assert x.game in [g['gameId'] for g in expect(f'/attendance/teams/{x.team}/games', x.manager)['games']]
    tap(x, 'OUT', by=x.rival, status=403)
    move(x, 1, '19:00')
    sql(f"UPDATE games SET status='postponed' WHERE id={x.game}")
    assert tap(x, 'GOING', status=409)['reply'] is None
    # Removing a game takes its answers with it.
    assert sql(f'DELETE FROM games WHERE id={x.game}; SELECT count(*) FROM game_attendance WHERE game_id={x.game}') == '0'


CHECKS = (check_switches, check_who, check_roster, check_moved, check_suspension, check_long_suspensions, check_season_over, check_race,
          check_taps, check_late)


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
