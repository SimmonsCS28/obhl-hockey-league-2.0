#!/usr/bin/env python3
"""Checks that GM access follows the draft, against a local stack on made-up data.

One person is a GM in the running season and another is drafted as a GM for the next one. Finalizing
has to give the new GM their tools and take the former GM's away, with nobody touching a role.

Needs the local_multi_league.sql seed. Creates a season, so run it once per database:
    python scripts/local/check-gm-access.py [gateway url]
"""
import json
import sys
import urllib.error
import urllib.parse
import urllib.request

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:18000').rstrip('/')
if urllib.parse.urlparse(BASE).hostname not in ('127.0.0.1', 'localhost'):
    sys.exit('Refusing anything but a local stack')
D = '/api/league/draft'
failures = 0


def call(method, path, token=None, body=None):
    headers = {'Content-Type': 'application/json'}
    if token:
        headers['Authorization'] = f'Bearer {token}'
    data = None if body is None else json.dumps(body).encode()
    try:
        with urllib.request.urlopen(urllib.request.Request(BASE + path, data, headers, method=method), timeout=30) as r:
            status, raw = r.status, r.read()
    except urllib.error.HTTPError as e:
        status, raw = e.code, e.read()
    try:
        return status, json.loads(raw) if raw else None
    except ValueError:
        return status, raw.decode(errors='replace')


def check(label, got, want):
    global failures
    failures += got != want
    print(('ok    ' if got == want else 'FAIL  ') + label + ('' if got == want else f'   got {got!r}'))


def login(name):
    status, body = call('POST', '/api/v1/auth/login', body={'usernameOrEmail': name, 'password': 'LocalHockey!26'})
    assert status == 200, (name, status, body)
    return body['token']


def can(token, team, season):
    """What somebody can do as this team's GM: see its ratings, change one, and rename the team."""
    status, roster = call('GET', f'/api/v1/gm/team/{team["id"]}/roster?seasonId={season}', token)
    sees = status == 200 and all('skillRating' in p for p in roster)
    player = call('GET', f'/api/v1/players?seasonId={season}&teamId={team["id"]}')[1][0]['id']
    rates = call('PATCH', f'/api/v1/gm/players/{player}/skill', token, {'skillRating': 6})[0] == 200
    renames = call('PUT', f'/api/v1/teams/{team["id"]}', token, {'name': team['name']})[0] == 200
    return {'sees': sees, 'rates': rates, 'renames': renames}


def is_gm(token, season):
    return any('GM' in m['roles'] for m in call('GET', '/api/v1/me/memberships', token)[1] if m['seasonId'] == season)


def listed_gms():
    return sorted(u['username'] for u in call('GET', '/api/v1/users', admin)[1] if 'GM' in u['roles'])


EVERYTHING = {'sees': True, 'rates': True, 'renames': True}
NOTHING = {'sees': False, 'rates': False, 'renames': False}

commissioner, admin, former, new = map(login, ('demo.commissioner', 'demo.admin', 'demo.rotate', 'demo.d'))
d = next(l['id'] for l in call('GET', '/api/v1/session-catalog')[1]['leagues'] if l['code'] == 'D')
old_season = call('GET', f'{D}/status?leagueId={d}', commissioner)[1]['seasons'][0]['id']
row = next(p for p in call('GET', f'/api/v1/players?seasonId={old_season}', admin)[1] if p['email'] == 'demo.rotate@example.test')
old_team = call('GET', f'/api/v1/teams/{row["teamId"]}')[1]
check('naming a GM on the Teams page', call('PUT', f'/api/v1/teams/{old_team["id"]}', admin, {'gmId': row['id']})[0], 200)

print('\nBefore the draft')
check('the current GM can manage their team', can(former, old_team, old_season), EVERYTHING)
check('the next GM cannot', can(new, old_team, old_season), NOTHING)
check('Users & Roles lists the current GM', listed_gms(), ['demo.rotate'])


def person(first, email, gm=False):
    return {'firstName': first, 'lastName': 'Skater', 'email': email, 'position': 'Forward', 'skillRating': 5,
            'isVeteran': True, 'status': 'Veteran', 'isGm': gm, 'isRef': False, 'buddyPick': ''}


season = call('POST', D + '/seasons', commissioner, {'leagueDefinitionId': d, 'name': 'Demo GM check · D', 'startDate': '2027-04-01',
              'endDate': '2027-06-30', 'sessionName': 'Demo GM check'})[1]['id']
board = {'seasonId': season, 'seasonName': '', 'teamCount': 2, 'isLive': True, 'playerPool': [], 'setup': None, 'teams': [
    {'id': 1, 'name': 'Team 1', 'color': 'White', 'players': [person('Drew', 'demo.d@example.test', True),
                                                              person('Riley', 'demo.rotate@example.test')]},
    {'id': 2, 'name': 'Team 2', 'color': 'Black', 'players': [person('Fake', 'fake.gm@example.test', True)]}]}
draft = call('POST', D + '/save', commissioner, board)[1]['id']
check('finalize the next season', call('POST', f'{D}/{draft}/finalize', commissioner)[0], 200)
teams = {t['name']: t for t in call('GET', f'/api/v1/teams?seasonId={season}')[1]}

print('\nAfter the draft, on the sign-ins from before it')
check('the new GM can manage their team', can(new, teams['Team 1'], season), EVERYTHING)
check('but not the other team', can(new, teams['Team 2'], season), NOTHING)
check('the former GM cannot manage the new team', can(former, teams['Team 1'], season), NOTHING)
check('nor their old one', can(former, old_team, old_season), NOTHING)
check('the site shows GM tools to the new GM only', (is_gm(new, season), is_gm(former, season), is_gm(former, old_season)),
      (True, False, False))
check('Users & Roles has caught up', listed_gms(), ['demo.d'])
account = next(u for u in call('GET', '/api/v1/users', admin)[1] if u['username'] == 'demo.d')
check('a GM\'s account can still be saved there',
      (call('PUT', f'/api/v1/users/{account["id"]}/roles', admin, {'roles': account['roles']})[0], listed_gms()), (200, ['demo.d']))

print('\nAll good' if not failures else f'\n{failures} failed')
sys.exit(bool(failures))
