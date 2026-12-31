#!/usr/bin/env python3
"""Checks that one person stays one person, against a local stack on made-up data.

Joins the kinds of pairs a new email used to leave behind, and checks that nothing is lost, that the
wrong pairs are refused, and that a sign-up with an older address finds the person it belongs to.

Needs the local_multi_league.sql seed and its Docker database. Run it once per database:
    python scripts/local/check-join-people.py [gateway url] [database container]
"""
import json
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:18000').rstrip('/')
DB = sys.argv[2] if len(sys.argv) > 2 else 'obhl-multileague-postgres'
if urllib.parse.urlparse(BASE).hostname not in ('127.0.0.1', 'localhost'):
    sys.exit('Refusing anything but a local stack')
label = subprocess.run(['docker', 'inspect', '-f', '{{index .Config.Labels "obhl.test"}}', DB], capture_output=True, text=True)
if label.stdout.strip() != 'multi-league':
    sys.exit('Refusing a database that is not the made-up one')
D = '/api/league/draft'
failures = 0


def sql(text):
    """Runs SQL and returns the last answer as JSON."""
    r = subprocess.run(['docker', 'exec', '-i', DB, 'psql', '-U', 'obhl_admin', '-d', 'obhl_db', '-qAt', '-v', 'ON_ERROR_STOP=1'],
                       input=text, capture_output=True, text=True, encoding='utf-8')
    if r.returncode:
        raise RuntimeError(r.stderr)
    lines = [x for x in r.stdout.splitlines() if x]
    return json.loads(lines[-1]) if lines else None


def one(query):
    return sql(f'SELECT to_json(({query}))')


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


def login(name, password='LocalHockey!26'):
    return call('POST', '/api/v1/auth/login', body={'usernameOrEmail': name, 'password': password})


def token(name):
    status, body = login(name)
    assert status == 200, (name, status, body)
    return body['token']


def person(email):
    return one(f"SELECT id FROM people WHERE email_lower='{email}'")


def user(email):
    return one(f"SELECT id FROM users WHERE lower(email)='{email}'")


def owner(email):
    """Who a sign-up with this address would be."""
    return one(f"SELECT obhl_person_for('{email}','','')")


def refusal(part, status=409):
    return lambda r: r[0] == status and part in (r[1] or {}).get('error', '')


NOW, OLD = (one(f"SELECT id FROM seasons WHERE name='{name}'") for name in ('Demo Winter 2026–27 · C', 'Demo Summer 2026 · C'))
if person('pat.new@example.test'):
    sys.exit('This database has been used already')

# (first, last, email, season it plays in, has an account, signed in on)
PEOPLE = [
    # Two accounts, one per season: the usual split.
    ('Pat', 'Splitter', 'pat.new@example.test', NOW, True, '2026-11-15'),
    ('Pat', "Splitt'er", 'pat.old@example.test', OLD, True, None),
    # The account was moved to a new address, and older seasons kept the previous one.
    ('Jo', 'Worker', 'jo.home@example.test', NOW, True, '2026-12-01'),
    ('Jo', 'Worker', 'jo.work@example.test', OLD, False, None),
    # Plays under one account and refs under another.
    ('Nik', 'Staff', 'nik.plays@example.test', NOW, True, None),
    ('Nik', 'Staff', 'nik.refs@example.test', None, True, '2026-09-09'),
    # Two people who share a name, in the same season.
    ('Tim', 'Twin', 'tim.one@example.test', NOW, False, None),
    ('Tim', 'Twin', 'tim.two@example.test', NOW, False, None),
    # Two people who share a name, in different seasons.
    ('Lee', 'Alike', 'lee.now@example.test', NOW, False, None),
    ('Lee', 'Alike', 'lee.then@example.test', OLD, False, None),
    # Somebody who only played long ago, and a placeholder address from a paper sign-up.
    ('Gone', 'Longago', 'gone@example.test', OLD, False, None),
    ('Paper', 'Signup', 'noemail+paper-1@obhl.invalid', NOW, False, None),
    # A drafted player without an account, who comes back with another address.
    ('Dana', 'Drafted', 'dana.old@example.test', OLD, False, None),
    # Two goalies who come back in a goalie file under new addresses.
    ('Gil', 'Keeper', 'gil.old@example.test', OLD, True, '2026-08-01'),
    ('Max', 'Netminder', 'max.other@example.test', OLD, True, '2026-08-01'),
]
script = []
for first, last, email, season, account, signed_in in PEOPLE:
    first, last = first.replace("'", "''"), last.replace("'", "''")
    if account:
        script.append(f"""INSERT INTO users(username,email,password_hash,role,is_active,first_name,last_name,must_change_password,last_login)
            VALUES('{email}','{email}',crypt('LocalHockey!26',gen_salt('bf',10)),'USER',true,'{first}','{last}',false,{f"'{signed_in}'" if signed_in else 'NULL'});
            INSERT INTO user_roles(user_id,role_id) SELECT u.id,r.id FROM users u,roles r WHERE u.email='{email}' AND r.name='USER';""")
    if season:
        position = 'G' if last in ('Keeper', 'Netminder') else 'F'
        script.append(f"""INSERT INTO players(first_name,last_name,email,position,season_id,team_id,is_active,skill_rating)
            VALUES('{first}','{last}','{email}','{position}',{season},(SELECT min(id) FROM teams WHERE season_id={season}),true,7);""")
sql('\n'.join(script))
P = {email: person(email) for _, _, email, *_ in PEOPLE}
U = {email: user(email) for _, _, email, _, account, _ in PEOPLE if account}
row = {email: one(f"SELECT id FROM players WHERE person_id={P[email]}") for _, _, email, season, *_ in PEOPLE if season}

# What they did: a goal and an assist each season, games in net, refereed and scored, and more.
sql(f"""
INSERT INTO teams(name,abbreviation,season_id,team_color,eliminated) VALUES('Summer Otters · Demo','MLX',{OLD},'#f97316',false);
INSERT INTO games(season_id,home_team_id,away_team_id,game_date,status,goalie1_id,scorekeeper_id)
  SELECT {OLD},min(id),max(id),'2026-07-01','completed',{U['pat.old@example.test']},{U['pat.old@example.test']} FROM teams WHERE season_id={OLD};
INSERT INTO games(season_id,home_team_id,away_team_id,game_date,status,goalie1_id)
  SELECT {NOW},min(id),max(id),'2026-11-05','completed',{U['pat.new@example.test']} FROM teams WHERE season_id={NOW};
INSERT INTO game_events(game_id,team_id,player_id,assist1_player_id,event_type,period,time_minutes,time_seconds)
  SELECT g.id,g.home_team_id,{row['pat.old@example.test']},{row['jo.work@example.test']},'goal',1,5,0 FROM games g WHERE g.season_id={OLD} AND g.game_date='2026-07-01';
INSERT INTO game_events(game_id,team_id,player_id,event_type,period,time_minutes,time_seconds)
  SELECT g.id,g.home_team_id,{row['pat.new@example.test']},'goal',1,6,0 FROM games g WHERE g.season_id={NOW} AND g.game_date='2026-11-05';
INSERT INTO season_goalies(user_id,season_id,is_fulltime,created_at,updated_at)
  VALUES({U['pat.old@example.test']},{NOW},true,now(),now()),({U['pat.new@example.test']},{NOW},false,now(),now());
INSERT INTO goalie_availability(user_id,season_id,week,status,created_at,updated_at,game_date)
  VALUES({U['pat.old@example.test']},{NOW},1,'UNAVAILABLE',now(),now(),'2027-01-08');
INSERT INTO league_roles(person_id,league_definition_id,role_code)
  SELECT {P['nik.refs@example.test']},id,'REF' FROM league_definitions WHERE code='C' ON CONFLICT DO NOTHING;
INSERT INTO player_profiles(email_lower,person_id,hometown,created_at,updated_at)
  VALUES('pat.old@example.test',{P['pat.old@example.test']},'Oldtown',now(),now()) ON CONFLICT DO NOTHING;
""")

admin, commissioner = token('demo.admin'), token('demo.commissioner')
rows_before = one('SELECT json_agg(id) FROM players')


def pairs():
    status, found = call('GET', '/api/v1/people/possibly-same', admin)
    assert status == 200, found
    return {frozenset((p['a']['email'], p['b']['email'])): p for p in found}


def join(keep, gone, by=None):
    return call('POST', '/api/v1/people/join', by or admin, {'keep': P[keep], 'join': P[gone]})


print('Who is asked about')
found = pairs()
pat = frozenset(('pat.new@example.test', 'pat.old@example.test'))
check('the four splits, both namesakes apart in time, nobody else', sorted(sorted(k)[0] for k in found),
      ['jo.home@example.test', 'lee.now@example.test', 'nik.plays@example.test', 'pat.new@example.test'])
side = next(s for s in (found[pat]['a'], found[pat]['b']) if s['email'] == 'pat.old@example.test')
check('with what each record did', (side['goals'], side['inNet'], side['scorekept'], side['hasAccount'], [s['season'] for s in side['seasons']]),
      (1, 1, 1, True, ['Demo Summer 2026 · C']))
check('the address in use is suggested', [found[k]['suggested'] for k in (pat, frozenset(('jo.home@example.test', 'jo.work@example.test')))],
      [P['pat.new@example.test'], P['jo.home@example.test']])
check('a commissioner cannot see this', call('GET', '/api/v1/people/possibly-same', commissioner)[0], 403)
check('or join anybody', join('pat.new@example.test', 'pat.old@example.test', commissioner)[0], 403)

print('Pairs that cannot be one person')
check('two on one player list', join('tim.one@example.test', 'tim.two@example.test'), refusal('player list of Demo Winter'))
P['demo.admin@example.test'] = person('demo.admin@example.test')
check('switching off an admin', join('pat.new@example.test', 'demo.admin@example.test'), refusal('admin account'))
check('somebody and themself', join('pat.new@example.test', 'pat.new@example.test'), refusal('two different people'))
sql(f"UPDATE games SET goalie2_id={U['pat.old@example.test']} WHERE goalie1_id={U['pat.new@example.test']}")
check('both working one game', join('pat.new@example.test', 'pat.old@example.test'), refusal('working the same game'))
sql(f"UPDATE games SET goalie2_id=NULL WHERE goalie1_id={U['pat.new@example.test']}")
check('and nothing changed', (one('SELECT count(*) FROM person_joins'), len(pairs())), (0, 4))

print('Two accounts')
check('join', join('pat.new@example.test', 'pat.old@example.test')[0], 204)
keep, u = P['pat.new@example.test'], U['pat.new@example.test']
check('one person', one("SELECT count(*) FROM people WHERE last_name LIKE 'Splitt%'"), 1)
check('both seasons, one email', one(f"SELECT json_agg(json_build_array(season_id,email) ORDER BY season_id) FROM players WHERE person_id={keep}"),
      [[NOW, 'pat.new@example.test'], [OLD, 'pat.new@example.test']])
check('both goals', one(f"SELECT count(*) FROM game_events e JOIN players r ON r.id=e.player_id WHERE r.person_id={keep}"), 2)
check('both games in net, and the one scored', one(f"SELECT json_build_array(count(*) FILTER (WHERE goalie1_id={u}),count(*) FILTER (WHERE scorekeeper_id={u})) FROM games"), [2, 1])
check('one goalie spot, still full time', one(f"SELECT json_agg(is_fulltime) FROM season_goalies WHERE season_id={NOW} AND user_id IN ({u},{U['pat.old@example.test']})"), [True])
check('the night off', one(f"SELECT count(*) FROM goalie_availability WHERE user_id={u} AND game_date='2027-01-08'"), 1)
check('the profile', one(f"SELECT json_build_array(hometown,email_lower,user_id) FROM player_profiles WHERE person_id={keep}"), ['Oldtown', 'pat.new@example.test', u])
check('the kept sign-in works', login('pat.new@example.test')[0], 200)
check('the other does not', login('pat.old@example.test')[0], lambda s: s in (400, 401, 403))
check('and an admin cannot turn it back on', (call('POST', f"/api/v1/users/{U['pat.old@example.test']}/reactivate", admin)[0],
      [u['email'] for u in call('GET', '/api/v1/users?everyone=true', admin)[1] if u['email'].endswith('.invalid')]), (404, []))
check('the old address leads to them', owner('pat.old@example.test'), keep)
check('and cannot start a second account', call('POST', '/api/v1/users', admin, {'username': 'pat2', 'email': 'pat.old@example.test',
      'password': 'Example!12', 'firstName': 'Pat', 'lastName': 'Splitter', 'roles': ['USER']}), refusal('already has an account'))
check('it is written down', one('SELECT json_build_array(joined_user_id,joined_by,moved->$$account$$->>$$email$$) FROM person_joins'),
      [U['pat.old@example.test'], user('demo.admin@example.test'), 'pat.old@example.test'])
check('joining again says so', join('pat.new@example.test', 'pat.old@example.test'), refusal('not there any more'))

print('Changing an email in Edit User')
edit = lambda email, **more: call('PUT', f"/api/v1/users/{U['jo.home@example.test']}", admin, {'email': email, **more})
status, body = edit('jo.work@example.test')
check('an older record is asked about', (status, body.get('samePerson'), 'Demo Summer 2026 · C' in body['error']), (409, True, True))
check('and nothing changed', (user('jo.home@example.test'), person('jo.work@example.test')), (U['jo.home@example.test'], P['jo.work@example.test']))
check('somebody else\'s is refused', edit('tim.one@example.test', samePerson=True), refusal('Another player record'))
check('an account\'s too', edit('demo.c@example.test'), refusal('Email already exists'))
check('yes joins them', edit('jo.work@example.test', samePerson=True)[0], 200)
jo = P['jo.home@example.test']
check('both seasons under the new address', one(f"SELECT json_agg(DISTINCT email) FROM players WHERE person_id={jo} HAVING count(*)=2"), ['jo.work@example.test'])
check('the assist came along', one(f"SELECT count(*) FROM game_events e JOIN players r ON r.id=e.assist1_player_id WHERE r.person_id={jo}"), 1)
check('a changed address is remembered', edit('jo.third@example.test')[0], 200)
check('under the same name', one("SELECT obhl_person_for('jo.work@example.test','Jo','Worker')"), jo)
check('going back works', edit('jo.home@example.test')[0], 200)

print('A player account and a staff account')
check('join, keeping the one that is used', join('nik.refs@example.test', 'nik.plays@example.test')[0], 204)
nik = P['nik.refs@example.test']
check('the season and the referee role are together', one(f"SELECT json_build_array((SELECT count(*) FROM players WHERE person_id={nik}),"
      f"(SELECT count(*) FROM league_roles WHERE person_id={nik} AND role_code='REF'),(SELECT user_id FROM people WHERE id={nik}))"), [1, 1, U['nik.refs@example.test']])

print('Generate New Users')
status, preview = call('GET', '/api/v1/users/generate-preview', admin)
ready = {p['email'] for p in preview['toCreate']}
check('this season\'s players', {'tim.one@example.test', 'tim.two@example.test'} <= ready, True)
check('not finished seasons, paper sign-ups or anybody with an account',
      ready & {'gone@example.test', 'dana.old@example.test', 'noemail+paper-1@obhl.invalid', 'pat.new@example.test', 'pat.old@example.test', 'jo.home@example.test'}, set())
check('a namesake waits for an answer', ([p['a']['lastName'] for p in preview['maybeSame']], 'lee.now@example.test' in ready), (['Alike'], False))
check('two different people', call('POST', '/api/v1/people/not-same', admin, {'one': P['lee.now@example.test'], 'other': P['lee.then@example.test']})[0], 204)
check('nobody is left to ask about', pairs(), {})
status, made = call('POST', '/api/v1/users/generate', admin)
check('now everybody gets one', (status, {'lee.now@example.test', 'tim.one@example.test', 'tim.two@example.test'} <= {m['email'] for m in made}, len(made)), (201, True, len(ready) + 1))
# They have no first password. An admin gives them one here; Forgot Password would email them a link.
check('nobody can guess the first password', login('tim.two@example.test', 'Welcome1!')[0], 401)
check('an admin sets one', call('PUT', f"/api/v1/users/{user('tim.two@example.test')}", admin, {'newPassword': 'LocalHockey!26'})[0], 200)
status, body = login('tim.two@example.test')
check('it works, and asks for their own', (status, (body or {}).get('mustChangePassword')), (200, True))
check('and there is nothing left to make', call('GET', '/api/v1/users/generate-preview', admin), (200, {'toCreate': [], 'maybeSame': []}))

print('A goalie file')
goalies = [{'firstName': 'Gil', 'lastName': 'Keeper', 'email': 'gil.new@example.test', 'phoneNumber': '', 'skillRating': 5},
           {'firstName': 'Max', 'lastName': 'Netminder', 'email': 'max.new@example.test', 'phoneNumber': '', 'skillRating': 4},
           {'firstName': 'Brand', 'lastName': 'Newgoalie', 'email': 'brand.goalie@example.test', 'phoneNumber': '', 'skillRating': 3}]
url = f'/api/v1/users/import-goalies{{}}?seasonId={NOW}'
status, preview = call('POST', url.format('/preview'), admin, goalies)
check('two names are already here', (status, [(m['fileEmail'], m['knownEmail'], m['skillRating']) for m in preview['maybeSame']]),
      (200, [('gil.new@example.test', 'gil.old@example.test', 7), ('max.new@example.test', 'max.other@example.test', 7)]))
check('same person', call('POST', f"/api/v1/people/{P['gil.old@example.test']}/emails", admin, {'email': 'gil.new@example.test'})[0], 204)
status, preview = call('POST', url.format('/preview'), admin, goalies)
check('Gil comes back with the rating on file', ([(g['goalie']['firstName'], g['skillRating']) for g in preview['toCarryForward']], len(preview['toImport']), len(preview['maybeSame'])),
      ([('Gil', 7)], 2, 1))
check('import', call('POST', url.format(''), admin, goalies)[0], 201)
check('Gil is one person with two seasons', one(f"SELECT json_agg(skill_rating) FROM players WHERE person_id={P['gil.old@example.test']}"), [7, 7])
check('Max is somebody else, and nobody is asked again', (person('max.new@example.test') != P['max.other@example.test'], pairs()), (True, {}))

print('A draft')
d = next(x['id'] for x in call('GET', '/api/v1/session-catalog')[1]['leagues'] if x['code'] == 'D')
status, made = call('POST', D + '/seasons', commissioner, {'leagueDefinitionId': d, 'name': 'Demo Join 2027 · D', 'startDate': '2027-04-01',
                                                          'endDate': '2027-06-30', 'sessionName': 'Demo Join 2027'})
assert status == 201, made


def drafted(first, last, email, **more):
    return {'firstName': first, 'lastName': last, 'email': email, 'position': 'Forward', 'skillRating': 5, 'isVeteran': True,
            'status': 'Veteran', 'isGm': False, 'isRef': False, 'buddyPick': '', **more}


board = {'seasonId': made['id'], 'seasonName': 'ignored', 'teamCount': 2, 'isLive': True, 'setup': None, 'playerPool': [], 'teams': [
    {'id': 1, 'name': 'Team 1', 'color': 'White', 'players': [
        drafted('First', 'Gm', 'gm1@example.test', isGm=True),
        # Draft setup was told this is the Dana who played before. The names match.
        drafted('Dana', 'Drafted', 'dana.new@example.test', samePersonEmail='dana.old@example.test', dbId=row['dana.old@example.test']),
        # An address Pat used before the join.
        drafted('Pat', 'Splitter', 'pat.old@example.test')]},
    {'id': 2, 'name': 'Team 2', 'color': 'Black', 'players': [
        drafted('Second', 'Gm', 'gm2@example.test', isGm=True),
        # A saved draft that names somebody with another name changes nothing.
        drafted('Not', 'Gone', 'not.gone@example.test', samePersonEmail='gone@example.test')]}]}
status, saved = call('POST', D + '/save', commissioner, board)
assert status == 200, saved
check('finalize', call('POST', f"{D}/{saved['id']}/finalize", commissioner)[0], 200)
check('Dana is one person, under the new address', one(f"SELECT json_agg(DISTINCT email) FROM players WHERE person_id={P['dana.old@example.test']} HAVING count(*)=2"), ['dana.new@example.test'])
check('Pat has three seasons', one(f'SELECT count(*) FROM players WHERE person_id={keep}'), 3)
check('another name is left alone', (person('gone@example.test'), person('not.gone@example.test') != P['gone@example.test']), (P['gone@example.test'], True))

csv = ('"First Name","Last Name","Email","New to the league?","OBHL Buddy Pick","Adult Hockey Skills Rating","Preferred Position"\r\n'
       '"Pat","Splitter","Pat.Old@Example.test"," "," ","Level 2","Forward"\r\n').encode()
boundary = uuid.uuid4().hex
form = (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="r.csv"\r\n'
        'Content-Type: text/csv\r\n\r\n').encode() + csv + f'\r\n--{boundary}--\r\n'.encode()
status, people = call('POST', f'/api/league/import/registration?leagueId={d}', commissioner, form, f'multipart/form-data; boundary={boundary}')
check('the sign-up file knows Pat by the old address', (status, [(p['email'], p['ratingFoundInDb'], p['potentialMatchFound']) for p in people]),
      (200, [('pat.new@example.test', True, False)]))

print('Afterwards')
check('no player row was lost', one(f"SELECT count(*) FROM players WHERE id IN ({','.join(map(str, rows_before))})"), len(rows_before))
check('everybody\'s rows carry the address they use', one("""SELECT count(*) FROM players r JOIN people p ON p.id=r.person_id LEFT JOIN users u ON u.id=p.user_id
    WHERE lower(trim(r.email)) IS DISTINCT FROM p.email_lower OR (u.id IS NOT NULL AND lower(trim(u.email)) IS DISTINCT FROM p.email_lower)"""), 0)
check('no address belongs to two people', one('SELECT count(*) FROM person_emails e JOIN people p ON p.email_lower=e.email_lower'), 0)
print('\nAll good' if not failures else f'\n{failures} failed')
sys.exit(bool(failures))
