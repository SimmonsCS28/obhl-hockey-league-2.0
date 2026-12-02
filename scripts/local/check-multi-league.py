#!/usr/bin/env python3
"""HTTP regression checks against the explicitly local fictional fixture. No tokens are printed."""
import json, os, urllib.request, urllib.error
BASE=f"http://127.0.0.1:{int(os.environ.get('OBHL_LOCAL_GATEWAY_PORT', '18000'))}/api/v1"
def call(path, token=None, scope=None, method='GET', data=None):
    headers={'Content-Type':'application/json'}
    if token: headers['Authorization']='Bearer '+token
    if scope: headers['X-League-Season-Id']=str(scope)
    req=urllib.request.Request(BASE+path,headers=headers,method=method,data=None if data is None else json.dumps(data).encode())
    try:
        with urllib.request.urlopen(req,timeout=25) as r: return r.status,json.loads(r.read() or b'null')
    except urllib.error.HTTPError as e:
        raw=e.read()
        try: body=json.loads(raw)
        except ValueError: body=raw.decode()
        return e.code,body

def check_announcement_feeds(seasons, admin_token):
    league_ids = {s['leagueCode']: s['leagueDefinitionId'] for s in seasons if s.get('leagueCode')}

    def feed(league=None):
        query = '' if league is None else f'&leagueDefinitionId={league_ids[league]}'
        status, rows = call('/announcements?activeOnly=true' + query)
        assert status == 200
        assert all(row['leagueDefinitionId'] in (None, league_ids.get(league)) for row in rows)
        return {row['id'] for row in rows}

    shared = feed()
    assert shared and shared < feed('C') and shared < feed('D')
    assert feed('C') & feed('D') == shared
    payload = {'title': 'Local audience check', 'content': 'Temporary integration check',
               'isActive': True, 'leagueDefinitionId': league_ids['C']}
    status, created = call('/announcements', admin_token, method='POST', data=payload)
    assert status == 200
    post_id = created['id']
    path = f'/announcements/{post_id}'
    try:
        assert post_id in feed('C') and post_id not in feed('D')
        for changes, visible in [
            ({'leagueDefinitionId': None}, True),
            ({'isActive': False}, False),
            ({'startDate': '2099-01-01'}, False),
            ({'endDate': '2000-01-01'}, False),
        ]:
            status, _ = call(path, admin_token, method='PUT', data={**payload, 'leagueDefinitionId': None, **changes})
            assert status == 200
            assert (post_id in feed('C')) == visible and (post_id in feed('D')) == visible
    finally:
        status, _ = call(path, admin_token, method='DELETE')
        assert status in (200, 204)
    print('PASS: announcement creation, audience edits, OBHL/C/D feeds, inactive posts and publication dates.')

def check_goalie_performance(admin, member, other_season, season):
    status, memberships = call('/me/memberships', member)
    assert status == 200
    membership = next(row for row in memberships if row['seasonId'] == season)
    status, users = call('/users', admin)
    assert status == 200
    user_id = next(user['id'] for user in users if user['username'] == 'demo.d')
    path = f'/users/{user_id}/memberships/{season}'
    status, original_roles = call(path + '/roles', admin)
    assert status == 200
    original = {**membership, 'roles':original_roles}
    try:
        for role in ('GM', 'GOALIE_COORDINATOR'):
            assert call(path, admin, method='PUT', data={**original,'roles':[*original_roles,role]})[0] == 200
            assert call(f'/goalies/performance?seasonId={season}',member)[0] == 200, role
            assert call(f'/goalies/performance?seasonId={other_season}',member)[0] == 403, role
    finally:
        assert call(path,admin,method='PUT',data=original)[0] == 200
    print('PASS: GM and goalie coordinator can read their competition performance panel.')

def main():
    status,seasons=call('/seasons')
    assert status==200,(status,seasons)
    c=next(s['id'] for s in seasons if s['name']=='Demo Winter 2026–27 · C')
    d=next(s['id'] for s in seasons if s['name']=='Demo Winter 2026–27 · D')
    tokens={}
    for username in ['demo.c','demo.d','demo.multi','demo.rotate','demo.coordinator','demo.admin']:
        status,login=call('/auth/login',method='POST',data={'usernameOrEmail':username,'password':'LocalHockey!26'})
        assert status==200,(username,status)
        tokens[username]=login['token']
    check_announcement_feeds(seasons, tokens['demo.admin'])
    for username,expected in [('demo.c',{'C'}),('demo.d',{'D'}),('demo.multi',{'C','D'}),('demo.rotate',{'C','D'})]:
        status,ms=call('/me/memberships',tokens[username])
        assert status==200 and {m['leagueCode'] for m in ms}==expected,(username,status,ms)
    status,ms=call('/me/memberships',tokens['demo.multi'])
    assert next(m for m in ms if m['seasonId']==c)['roles']==['PLAYER']
    assert set(next(m for m in ms if m['seasonId']==d)['roles'])=={'PLAYER','GOALIE','REF'}
    for scope in [c,d]:
        status,dash=call(f'/user/dashboard?seasonId={scope}',tokens['demo.multi'],scope)
        assert status==200 and dash.get('team',{}).get('seasonId')==scope,('dashboard',scope,status,dash)
        status,teams=call(f'/teams?seasonId={scope}')
        assert status==200 and len(teams)==4 and all(t['seasonId']==scope for t in teams)
        status,games=call(f'/games?seasonId={scope}')
        assert status==200 and len(games)==12 and all(g['seasonId']==scope for g in games)
    check_goalie_performance(tokens['demo.admin'],tokens['demo.d'],c,d)
    goalie = tokens['demo.multi']
    availability = '/goalie/availability'
    status,weeks = call(f'{availability}?seasonId={d}',goalie)
    assert status == 200 and weeks, ('D goalie availability',status)
    night = next(n for week in weeks for n in week['nights'])
    payload = {'seasonId':d,'date':night['date'],'status':'UNAVAILABLE' if night['status']=='AVAILABLE' else 'AVAILABLE'}
    try:
        status,updated = call(availability,goalie,method='PUT',data=payload)
        assert status == 200 and any(n['date']==night['date'] and n['status']==payload['status'] for w in updated for n in w['nights'])
        assert call(f'{availability}?seasonId={c}',goalie)[0] == 403
        assert call(availability,goalie,method='PUT',data={**payload,'seasonId':c})[0] == 403
    finally:
        assert call(availability,goalie,method='PUT',data={**payload,'status':night['status']})[0] == 200
    print('PASS: D goalie reads and updates a night; C availability stays restricted.')
    status,_=call(f'/coordinator/assignments?seasonId={c}&role=SCOREKEEPER',tokens['demo.coordinator'],c)
    assert status==200,('C coordinator',status)
    status,_=call(f'/coordinator/assignments?seasonId={d}&role=SCOREKEEPER',tokens['demo.coordinator'],c)
    assert status==403,('D coordinator should be forbidden despite C hint',status)
    status,_=call('/users',tokens['demo.multi'],c)
    assert status==403,('D staff cannot access C user directory',status)
    status,users=call(f'/users?seasonId={d}&role=REF',tokens['demo.multi'],d)
    assert status==200 and len(users)==1 and users[0]['username']=='demo.multi',('D directory',status,users)
    status,coordinator=call('/me/memberships',tokens['demo.coordinator'])
    original=next(m for m in coordinator if m['seasonId']==c)
    status,users=call('/users',tokens['demo.admin'])
    coordinator_id=next(u['id'] for u in users if u['username']=='demo.coordinator')
    path=f'/users/{coordinator_id}/memberships/{c}'
    try:
        status,_=call(path,tokens['demo.admin'],method='PUT',data={**original,'roles':['PLAYER']})
        assert status==200,('membership update',status)
        status,_=call(f'/coordinator/assignments?seasonId={c}&role=SCOREKEEPER',tokens['demo.coordinator'],c)
        assert status==403,('revoked role must affect existing token immediately',status)
    finally:
        status,_=call(path,tokens['demo.admin'],method='PUT',data=original)
        assert status==200,('restore fixture role',status)
    print('PASS: live revocation and restoration; six logins; membership arrays; C/D dashboards, teams and schedules; coordinator and staff role isolation.')

if __name__=='__main__': main()
