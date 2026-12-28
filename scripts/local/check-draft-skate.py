#!/usr/bin/env python3
"""Runs a draft skate against a local stack on made-up data: file, jerseys, GMs rating, averages, and the draft that ends it.

Needs the local_multi_league.sql seed, where demo.commissioner runs D league only. Discards D's draft
skate if there is one, and creates a season:  python scripts/local/check-draft-skate.py [gateway url]
"""
import json
import sys
import time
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


def upload(token, league, *rows, header='First Name,Last Name,Email,New to the league?,Preferred Position'):
    boundary = uuid.uuid4().hex
    form = (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="signups.csv"\r\nContent-Type: text/csv\r\n\r\n'
            + '\r\n'.join((header, *rows)) + f'\r\n--{boundary}--\r\n').encode()
    return call('POST', f'{S}/registration?leagueId={league}', token, form, f'multipart/form-data; boundary={boundary}')


S, P, D = '/api/league/draft-skate', '/api/v1/auth/draft-skate', '/api/league/draft'
commissioner, admin, member = map(login, ('demo.commissioner', 'demo.admin', 'demo.d'))
catalog = {l['code']: l['id'] for l in call('GET', '/api/v1/session-catalog')[1]['leagues']}
c, d = catalog['C'], catalog['D']


def current():
    return call('GET', f'{S}?leagueId={d}', commissioner)[1]['skate']


old = current()
if old:
    call('DELETE', f'{S}/{old["id"]}', commissioner)
check('D has no draft skate', current(), None)

# ---- the file
check('nobody new means nothing to rate', upload(commissioner, d, 'Vera,Vet,vera@example.test,No,Forward'),
      lambda r: r[0] == 400 and 'answered Yes' in r[1]['error'])
check('a file without the question is refused', upload(commissioner, d, 'Vera,Vet,vera@example.test', header='First Name,Last Name,Email'),
      lambda r: r[0] == 400 and 'New to the league?' in r[1]['error'])
check('neither started one', current(), None)
rows = ('Ana,Ruiz,ana@example.test,Yes,Defense', 'Bo,Lee,lee@example.test,Yes,Forward', 'Al,Lee,lee@example.test,Yes,Forward',
        'Cy,Oh,cy@example.test,yes,Forward', 'Vera,Vet,vera@example.test,No,Forward', 'Una,Sure,una@example.test,SIT_DEFAULT,Forward')
check('another league is refused', upload(commissioner, c, *rows)[0], 403)
check('an unappointed admin is refused', upload(admin, d, *rows)[0], 403)
with ThreadPoolExecutor(4) as pool:
    together = list(pool.map(lambda _: upload(commissioner, d, *rows), range(4)))
check('four uploads at once start one skate', ({r[0] for r in together}, len({r[1]['skate']['id'] for r in together})), ({200}, 1))
skate = current()
k = f'{S}/{skate["id"]}'
check('only the Yes answers are on it, once each', [(r['firstName'], r['lastName'], r['position']) for r in skate['rookies']],
      [('Al', 'Lee', 'Forward'), ('Bo', 'Lee', 'Forward'), ('Cy', 'Oh', 'Forward'), ('Ana', 'Ruiz', 'Defense')])
ids = {r['firstName']: r['id'] for r in skate['rookies']}

# ---- jerseys
edits = {ids['Ana']: {'jerseyColor': 'White', 'jerseyNumber': '00'}, ids['Bo']: {'jerseyColor': 'Black', 'jerseyNumber': '7'}}
check('jerseys are saved', call('PUT', k + '/rookies', commissioner, edits),
      lambda r: r[0] == 200 and {x['firstName']: (x['jerseyColor'], x['jerseyNumber']) for x in r[1]['rookies']}
      == {'Ana': ('White', '00'), 'Bo': ('Black', '7'), 'Al': ('', ''), 'Cy': ('', '')})
call('PUT', k + '/rookies', commissioner, {ids['Bo']: {'jerseyNumber': '8'}})
check('changing one thing leaves the rest', next((r['jerseyColor'], r['jerseyNumber']) for r in current()['rookies'] if r['firstName'] == 'Bo'), ('Black', '8'))
check('a number has to be a number', call('PUT', k + '/rookies', commissioner, {ids['Bo']: {'jerseyNumber': 'x'}})[0], 400)

# ---- the GMs, with no sign-in anywhere
join = skate['joinToken']
check('the link says which league', call('GET', f'{P}/join?t={join}')[0], 200)
check('a made-up link does not work', call('GET', f'{P}/join?t=nope')[0], 404)
gms = {}
for name in ('Gwen One', 'Gus Two', 'Gia Three'):
    status, body = call('POST', P + '/join', body={'token': join, 'name': name})
    gms[name] = body['token']
check('three GMs have three pages', len(set(gms.values())), 3)
check('the same name twice is refused', call('POST', P + '/join', body={'token': join, 'name': ' gwen  ONE '}),
      lambda r: r[0] == 409 and 'already has a page' in r[1]['error'])
check('no name is refused', call('POST', P + '/join', body={'token': join, 'name': ' '})[0], 400)
gwen, gus, gia = gms.values()
status, sheet = call('GET', f'{P}/sheet?t={gwen}')
check('a page shows names, positions and jerseys', [(r['firstName'], r['position'], r['jerseyColor'], r['jerseyNumber']) for r in sheet['rookies']][-1],
      ('Ana', 'Defense', 'White', '00'))
check('and no email, no other GM and no average', json.dumps(sheet), lambda s: not any(x in s for x in ('@', 'Gus', 'average', join)))


def rate(token, **ratings):
    return call('PUT', P + '/sheet', body={'token': token, 'ratings': {ids[n]: r for n, r in ratings.items()}})


with ThreadPoolExecutor(3) as pool:
    codes = list(pool.map(lambda x: x()[0], (
        lambda: rate(gwen, Ana=5, Bo=9, Al=2), lambda: rate(gus, Ana=6, Bo=8, Cy=10), lambda: rate(gia, Bo=8))))
check('all three rate at once', codes, [200, 200, 200])


def mine(token):
    return {r['firstName']: r['rating'] for r in call('GET', f'{P}/sheet?t={token}')[1]['rookies']}


check('each GM has their own ratings', (mine(gwen), mine(gus)), ({'Ana': 5, 'Bo': 9, 'Al': 2, 'Cy': None}, {'Ana': 6, 'Bo': 8, 'Al': None, 'Cy': 10}))
rate(gwen, Al=None)
check('a rating can be taken back', mine(gwen)['Al'], None)
check('0 and 11 are refused', (rate(gwen, Al=0)[0], rate(gwen, Al=11)[0]), (400, 400))
averages = {r['firstName']: (r['average'], r['ratings']) for r in current()['rookies']}
check('averages are rounded, a half goes up', averages, {'Ana': (6, 2), 'Bo': (8, 3), 'Al': (None, 0), 'Cy': (10, 1)})
call('PUT', k + '/rookies', commissioner, {ids['Cy']: {'absent': True}})
check('an absent player shows as absent to the GMs', next(r['absent'] for r in call('GET', f'{P}/sheet?t={gwen}')[1]['rookies'] if r['firstName'] == 'Cy'), True)
check('and has no average', next(r['average'] for r in current()['rookies'] if r['firstName'] == 'Cy'), None)
call('PUT', k + '/rookies', commissioner, {ids['Cy']: {'absent': False}})
check('until they turn up after all', next(r['average'] for r in current()['rookies'] if r['firstName'] == 'Cy'), 10)

# ---- finalize
check('a GM finalizes', call('POST', P + '/sheet/finalize', body={'token': gwen}), lambda r: r[0] == 200 and r[1]['finalizedAt'])
check('and cannot rate after that', rate(gwen, Ana=1), lambda r: r[0] == 409 and 'finalized' in r[1]['error'])
check('nothing changed', mine(gwen)['Ana'], 5)
people = {g['name']: g for g in current()['gms']}
check('the commissioner sees who is done', {n: (g['rated'], bool(g['finalizedAt'])) for n, g in people.items()},
      {'Gwen One': (2, True), 'Gus Two': (3, False), 'Gia Three': (1, False)})
call('POST', f'{k}/gms/{people["Gwen One"]["id"]}/reopen', commissioner)
check('a reopened page can be changed', rate(gwen, Ana=3)[0], 200)
call('DELETE', f'{k}/gms/{people["Gia Three"]["id"]}', commissioner)
check('a removed page is gone, with its ratings', (call('GET', f'{P}/sheet?t={gia}')[0], next(r['ratings'] for r in current()['rookies'] if r['firstName'] == 'Bo')), (404, 2))

# ---- a newer file, and a new link
status, newer = upload(commissioner, d, 'Ana,Ruiz-Diaz,ana@example.test,Yes,Forward', 'Bo,Lee,lee@example.test,Yes,Forward',
                       'Cy,Oh,cy@example.test,Yes,Forward', 'Late,Comer,late@example.test,Yes,Defense')
check('a newer file adds and keeps', (newer['added'], newer['missing'], len(newer['skate']['rookies'])), (1, 1, 5))
check('a corrected name keeps its jersey and ratings', next((r['lastName'], r['jerseyNumber'], r['ratings']) for r in newer['skate']['rookies'] if r['firstName'] == 'Ana'),
      ('Ruiz-Diaz', '00', 2))
call('POST', k + '/link', commissioner)
check('the old link is dead and pages still work', (call('GET', f'{P}/join?t={join}')[0], call('GET', f'{P}/sheet?t={gus}')[0]), (404, 200))
for who, token in (('an admin', admin), ('a member', member), ('nobody', None)):
    codes = {call(method, path, token, body)[0] for method, path, body in (
        ('GET', f'{S}?leagueId={d}', None), ('PUT', k + '/rookies', {}), ('POST', k + '/link', None), ('DELETE', k, None))}
    check(f'{who} cannot use the commissioner\'s side', codes, {401 if token is None else 403})

# ---- the draft ends it
stamp = int(time.time())
status, season = call('POST', D + '/seasons', commissioner, {'leagueDefinitionId': d, 'name': f'Skate check {stamp} · D', 'startDate': '2028-04-01',
                                                            'endDate': '2028-06-30', 'sessionName': f'Skate check {stamp}'})
assert status == 201, (status, season)


def person(n, gm):
    return {'firstName': f'Skate{n}', 'lastName': 'Checker', 'email': f'skate{n}@example.test', 'position': 'Forward', 'skillRating': 5,
            'isVeteran': True, 'status': 'Veteran', 'isGm': gm, 'isRef': False, 'buddyPick': ''}


board = {'seasonId': season['id'], 'seasonName': season['name'], 'teamCount': 2, 'isLive': True, 'playerPool': [],
         'teams': [{'id': i, 'name': f'Team {i}', 'color': 'White', 'players': [person(i, True), person(i + 2, False)]} for i in (1, 2)]}
status, draft = call('POST', D + '/save', commissioner, board)
check('the draft starts', status, 200)
check('the skate is still there while drafting', current()['id'], skate['id'])
check('the draft is finalized', call('POST', f'{D}/{draft["id"]}/finalize', commissioner)[0], 200)
check('that ends the skate', (current(), call('GET', f'{P}/sheet?t={gus}')[0], rate(gus, Ana=9)[0]), (None, 404, 404))
check('and it cannot be changed any more', call('PUT', k + '/rookies', commissioner, {ids['Ana']: {'absent': True}})[0], 409)
print('\nAll good' if not failures else f'\n{failures} failed')
sys.exit(bool(failures))
