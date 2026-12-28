#!/usr/bin/env python3
"""Walks a league draft from setup to finalize against a local stack on made-up data.

Needs the local_multi_league.sql seed, where demo.commissioner runs D league only. Creates a
season, so run it once per database:  python scripts/local/check-draft-setup.py [gateway url]
"""
import json
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:18000').rstrip('/')
if urllib.parse.urlparse(BASE).hostname not in ('127.0.0.1', 'localhost'):
    sys.exit('Refusing anything but a local stack')
failures = 0


def call(method, path, token=None, body=None, content_type='application/json'):
    data = body if isinstance(body, bytes) or body is None else json.dumps(body).encode()
    headers = {'Content-Type': content_type}
    if token:
        headers['Authorization'] = f'Bearer {token}'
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
    ok = want(got) if callable(want) else got == want
    failures += not ok
    print(('ok    ' if ok else 'FAIL  ') + label + ('' if ok else f'   got {got!r}'))


def login(name):
    status, body = call('POST', '/api/v1/auth/login', body={'usernameOrEmail': name, 'password': 'LocalHockey!26'})
    assert status == 200, (name, status, body)
    return body['token']


D = '/api/league/draft'
commissioner, admin, member = map(login, ('demo.commissioner', 'demo.admin', 'demo.d'))
catalog = {l['code']: l['id'] for l in call('GET', '/api/v1/session-catalog')[1]['leagues']}
c, d = catalog['C'], catalog['D']

check('commissioner sees only D', [x['code'] for x in call('GET', D + '/leagues', commissioner)[1]], ['D'])
check('an unappointed admin sees no leagues', call('GET', D + '/leagues', admin), (200, []))
check('commissioner cannot look at C', call('GET', f'{D}/status?leagueId={c}', commissioner)[0], 403)
status, before = call('GET', f'{D}/status?leagueId={d}', commissioner)
check('D has no draft in progress', before['openDraft'], None)
current = before['seasons'][0]
check('the season with teams says so', current['state'], 'has_teams')
check('and cannot be drafted', call('POST', D + '/save', commissioner, {'seasonId': current['id'], 'teams': []}),
      lambda r: r[0] == 409 and 'already has' in r[1]['error'])

season = {'leagueDefinitionId': d, 'name': 'Demo Spring 2027 · D', 'startDate': '2027-04-01', 'endDate': '2027-06-30',
          'sessionName': 'Demo Spring 2027'}
check('no season for another league', call('POST', D + '/seasons', commissioner, {**season, 'leagueDefinitionId': c})[0], 403)
check('no season for an admin', call('POST', D + '/seasons', admin, season)[0], 403)
status, made = call('POST', D + '/seasons', commissioner, season)
check('season created', status, 201)
check('it starts out upcoming and not active', (made['status'], made['isActive']), ('upcoming', False))
check('the same season twice is refused', call('POST', D + '/seasons', commissioner, season),
      lambda r: r[0] == 409 and 'already has a season' in r[1]['error'])
check('bad dates are refused', call('POST', D + '/seasons', commissioner, {**season, 'endDate': '2027-01-01'})[0], 400)


def person(n, team_gm=False):
    return {'firstName': f'Fake{n}', 'lastName': 'Skater', 'email': f'fake{n}@example.test', 'position': 'Forward',
            'skillRating': 5, 'isVeteran': True, 'status': 'Veteran', 'isGm': team_gm, 'isRef': False, 'buddyPick': ''}


setup = {'seasonId': made['id'], 'seasonName': 'ignored', 'teamCount': 2, 'isLive': False,
         'playerPool': [person(n, n < 3) for n in range(1, 7)], 'teams': [], 'setup': {'step': 'review', 'ticked': [1, 2]}}
with ThreadPoolExecutor(4) as pool:
    together = list(pool.map(lambda _: call('POST', D + '/save', commissioner, setup), range(4)))
check('four starts at once make one draft', sorted(r[0] for r in together), [200, 409, 409, 409])
draft = next(r[1] for r in together if r[0] == 200)['id']
stored = json.loads(call('GET', f'{D}/{draft}', commissioner)[1]['draftData'])
check('the setup answers come back as sent', stored['setup'], setup['setup'])
check('status shows the draft, still in setup', call('GET', f'{D}/status?leagueId={d}', commissioner)[1]['openDraft'],
      lambda o: o['id'] == draft and o['onBoard'] is False)
for who, token in (('an unappointed admin', admin), ('a member', member)):
    for method, path in (('GET', ''), ('PUT', 'save'), ('DELETE', 'save'), ('POST', 'finalize'), ('POST', 'share')):
        url = f'{D}/save/{draft}' if path == 'save' else f'{D}/{draft}' + (f'/{path}' if path else '')
        check(f'{who} cannot {method} {path or "read"}', call(method, url, token, setup if path == 'save' else None)[0], 403)
check('it cannot move to another season', call('PUT', f'{D}/save/{draft}', commissioner, {**setup, 'seasonId': current['id']})[0], 409)
check('it cannot be finalized during setup', call('POST', f'{D}/{draft}/finalize', commissioner)[0], 400)
check('discard works', call('DELETE', f'{D}/save/{draft}', commissioner)[0], 204)
check('a discarded draft cannot be written to', call('PUT', f'{D}/save/{draft}', commissioner, setup)[0], 409)

board = {**setup, 'isLive': True, 'setup': None, 'playerPool': [person(5), person(6)],
         'teams': [{'id': i, 'name': f'Team {i}', 'color': 'White', 'players': [person(i, True), person(i + 2)]} for i in (1, 2)]}
status, second = call('POST', D + '/save', commissioner, board)
check('a new draft can start after that', status, 200)
draft = second['id']
check('a setup screen left open cannot save over the board', call('PUT', f'{D}/save/{draft}', commissioner, setup),
      lambda r: r[0] == 409 and 'already been created' in r[1]['error'])
status, result = call('POST', f'{D}/{draft}/finalize', commissioner)
check('finalize', (status, (result or {}).get('seasonId')), (200, made['id']))
check('a finished draft cannot be overwritten', call('PUT', f'{D}/save/{draft}', commissioner, board),
      lambda r: r[0] == 409 and 'already finished' in r[1]['error'])
check('or finalized again', call('POST', f'{D}/{draft}/finalize', commissioner)[0], 409)
check('or discarded', call('DELETE', f'{D}/save/{draft}', commissioner)[0], 409)
check('or drafted over', call('POST', D + '/save', commissioner, board),
      lambda r: r[0] == 409 and 'already finished' in r[1]['error'])
after = call('GET', f'{D}/status?leagueId={d}', commissioner)[1]
check('the season now reads as drafted', next(s['state'] for s in after['seasons'] if s['id'] == made['id']), 'drafted')
check('its two GMs come back as last season\'s', sorted(p['email'] for p in call('GET', f'{D}/last-gms?leagueId={d}', commissioner)[1]),
      ['fake1@example.test', 'fake2@example.test'])
check('people can be found by name', [p['email'] for p in call('GET', f'{D}/people?leagueId={d}&q=fake3%20sk', commissioner)[1]],
      ['fake3@example.test'])

csv = ('"First Name","Last Name","Email","New to the league?","OBHL Buddy Pick","Adult Hockey Skills Rating","Preferred Position"\r\n'
       '"Fake3","Skater","Fake3@Example.test"," "," ","Level 2","Forward"\r\n'
       '"Brand","New","brand@example.test","Yes","Fake3 Skater","Level 4","Defense"\r\n').encode()
boundary = uuid.uuid4().hex
form = (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="r.csv"\r\n'
        'Content-Type: text/csv\r\n\r\n').encode() + csv + f'\r\n--{boundary}--\r\n'.encode()
kind = f'multipart/form-data; boundary={boundary}'
check('an admin cannot import', call('POST', f'/api/league/import/registration?leagueId={d}', admin, form, kind)[0], 403)
status, people = call('POST', f'/api/league/import/registration?leagueId={d}', commissioner, form, kind)
check('the commissioner can', status, 200)
check('ratings: found one, left the other', [(p['skillRating'], p['ratingFoundInDb'], p['selfRating']) for p in people],
      [(5, True, 'Level 2'), (0, False, 'Level 4')])
print('\nAll good' if not failures else f'\n{failures} failed')
sys.exit(bool(failures))
