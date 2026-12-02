#!/usr/bin/env python3
"""Exercise scoring permissions on two fictional fixtures through the local gateway."""
from pathlib import Path
import runpy

call = runpy.run_path(str(Path(__file__).with_name('check-multi-league.py')))['call']


def expect(path, token=None, method='GET', data=None, status=200):
    actual, body = call(path, token, method=method, data=data)
    assert actual == status, (method, path, actual, status)
    return body


def login(username):
    return expect('/auth/login', method='POST', data={
        'usernameOrEmail': username, 'password': 'LocalHockey!26'
    })


def main():
    admin = login('demo.admin')['token']
    referee = login('demo.multi')['token']
    scorer = login('demo.c')
    commissioner = login('demo.d')
    token = scorer['token']
    manager = commissioner['token']
    seasons = expect('/seasons')
    d, c = [next(s for s in seasons if s['name'] == f'Demo Winter 2026–27 · {code}') for code in ('D', 'C')]
    games = expect(f"/games?seasonId={d['id']}")
    game, other = [g for g in games if g['status'] == 'scheduled' and g.get('scorekeeperId') is None][:2]
    c_game = next(g for g in expect(f"/games?seasonId={c['id']}") if g['status'] == 'scheduled')
    path = f"/games/{game['id']}"
    payload = {'homeScore': 2, 'awayScore': 1, 'endedInOT': False}

    def roles(account):
        return f"/users/{account['user']['id']}/leagues/{d['leagueDefinitionId']}/roles"

    def assign(user_id):
        expect('/coordinator/admin-assign', manager, 'POST',
               {'gameId': game['id'], 'role': 'SCOREKEEPER', 'slot': 1, 'userId': user_id})

    def standings():
        return {t['id']: (t['wins'], t['losses'], t['points'], t['goalsFor'], t['goalsAgainst'])
                for t in expect(f"/teams?seasonId={d['id']}")}

    scorer_roles = expect(roles(scorer), admin)
    manager_roles = expect(roles(commissioner), admin)
    assigned = False
    try:
        expect(roles(commissioner), admin, 'PUT', ['LEAGUE_ADMIN'])
        expect(roles(scorer), admin, 'PUT', ['SCOREKEEPER'])
        expect(path + '/finalize', referee, 'POST', payload, 403)
        expect(f"/games/{c_game['id']}/finalize", manager, 'POST', payload, 403)
        assert expect(path + '/scoring-access', manager)['canScore']
        assert expect(path + '/scoring-access', admin)['canScore']

        assert expect(path + '/scoring-access', token)['canScore']
        assert expect(f"/games/{other['id']}/scoring-access", token)['canScore']
        expect(f"/games/{c_game['id']}/finalize", token, 'POST', payload, 403)
        before = standings()
        expect(path + '/finalize', token, 'POST', payload)
        after = standings()
        home, away = game['homeTeamId'], game['awayTeamId']
        assert after[home][0] == before[home][0] + 1
        assert after[away][1] == before[away][1] + 1
        expect(path + '/unfinalize', token, 'POST')
        assert standings() == before
        expect(path + '/start', token, 'POST')
        expect(path + '/revert-to-scheduled', token, 'POST', status=403)
        expect(path + '/revert-to-scheduled', manager, 'POST')
        assert expect(path)['status'] == 'scheduled'

        assign(scorer['user']['id'])
        assigned = True
        expect(f"/coordinator/unpublish?gameId={game['id']}&role=SCOREKEEPER", manager, 'POST')
        assert expect(path + '/scoring-access', token)['canScore']
        expect(roles(scorer), admin, 'PUT', [])
        assert not expect(path + '/scoring-access', token)['canScore']
        expect(path + '/finalize', token, 'POST', payload, 403)
        print('PASS: same-league fill-in scores and reopens, other league and referee denied, reset restricted, revocation immediate')
    finally:
        state = expect(path)
        if state['status'] == 'completed':
            expect(path + '/unfinalize', admin, 'POST')
        if expect(path)['status'] != 'scheduled':
            expect(path + '/revert-to-scheduled', admin, 'POST')
        if assigned:
            assign(None)
        expect(roles(scorer), admin, 'PUT', scorer_roles)
        expect(roles(commissioner), admin, 'PUT', manager_roles)


if __name__ == '__main__':
    main()
