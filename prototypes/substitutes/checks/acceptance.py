"""Run against the installed local demo with a temporary store and synthetic accounts."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from email import policy
from email.parser import BytesParser
from http.cookiejar import CookieJar
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.request import HTTPCookieProcessor, ProxyHandler, Request, build_opener


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Browser:
    def __init__(self, service):
        self.base = service
        self.http = build_opener(ProxyHandler({}), HTTPCookieProcessor(CookieJar()))

    def call(self, path, payload=None):
        data = None if payload is None else json.dumps(payload).encode()
        request = Request(self.base + path, data=data, headers={
            "Content-Type": "application/json", "X-OBHL-Demo": "1",
        })
        with self.http.open(request, timeout=3) as response:
            body = response.read()
            if response.headers.get_content_type() == "application/json":
                return json.loads(body)
            return body

    def login(self, persona):
        self.call("/api/login", {"persona": persona})
        return self

    def act(self, kind, action, **fields):
        return self.call("/api/action", {"kind": kind, "action": action, **fields})

    def offers(self, kind):
        return [m for m in self.call("/api/state")["inbox"] if m["kind"] == kind and m.get("offerId")]

    def offer(self, kind):
        return eventually(lambda: next(iter(self.offers(kind)), None))


def eventually(check, seconds=10):
    until = time.monotonic() + seconds
    while True:
        result = check()
        if result:
            return result
        if time.monotonic() >= until:
            raise AssertionError("Timed out waiting for " + repr(check))
        time.sleep(0.1)


def blocked(action, allowed=(400, 401, 403, 404, 409)):
    try:
        action()
    except HTTPError as error:
        assert error.code in allowed, error.code
        return
    raise AssertionError("The request unexpectedly succeeded")


class Service:
    def __init__(self, command, directory, offer_seconds=120, game_seconds=3600):
        self.command = command
        self.directory = Path(directory)
        self.port = free_port()
        self.base = "http://127.0.0.1:" + str(self.port)
        self.env = dict(os.environ, OBHL_SUBS_DATA=str(self.directory / "data"),
                        OBHL_SUBS_PORT=str(self.port), OBHL_SUBS_OFFER_SECONDS=str(offer_seconds),
                        OBHL_SUBS_GAME_SECONDS=str(game_seconds))
        self.process = None

    @contextmanager
    def running(self):
        with (self.directory / "process.log").open("ab") as output:
            self.process = subprocess.Popen([self.command], env=self.env, stdout=output,
                                            stderr=subprocess.STDOUT)
            try:
                def ready():
                    if self.process.poll() is not None:
                        raise RuntimeError((self.directory / "process.log").read_text()[-3000:])
                    try:
                        return Browser(self.base).call("/api/personas")
                    except (URLError, ConnectionError):
                        return None
                eventually(ready)
                yield self
            finally:
                self.process.terminate()
                try:
                    self.process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    self.process.kill()
                    self.process.wait(timeout=3)

    def user(self, who):
        return Browser(self.base).login(who)


def interested(service, team="home", candidate="pat"):
    browser = service.user(candidate)
    notice = browser.offer("player")
    browser.act("player", "interested", team=team, offerId=notice["offerId"])
    return notice


def headcount(view, team):
    entry = next(item for item in view["attendance"]["teams"] if item["id"] == team)
    return entry["skatingCount"]


def test_attendance_and_race(command, directory):
    service = Service(command, directory)
    with service.running():
        home, away = service.user("home"), service.user("away")
        member = service.user("h7")
        assert headcount(home.call("/api/state"), "home") == 6
        for obsolete in ("undecided", "maybe"):
            blocked(lambda: member.act("player", "attendance", response=obsolete))
        assert headcount(home.call("/api/state"), "home") == 6
        assert all(not t["roster"] for t in member.call("/api/state")["attendance"]["teams"])
        member.act("player", "attendance", response="going")
        member.act("player", "attendance", response="going")
        assert headcount(home.call("/api/state"), "home") == 7
        home.act("player", "open", team="home")
        first = interested(service, candidate="pat")
        interested(service, candidate="jamie")
        # Getting volunteers is separate from using them. No invitation changes the lineup.
        assert headcount(home.call("/api/state"), "home") == 7
        blocked(lambda: home.act("player", "approve", team="home", candidateIds=["pat"]))
        member.act("player", "attendance", response="out")
        assert headcount(home.call("/api/state"), "home") == 6
        home.act("player", "approve", team="home", candidateIds=["pat"])
        away.act("player", "approve", team="home", candidateIds=["jamie"])
        assert headcount(home.call("/api/state"), "home") == 6
        # A new Going RSVP arrives while GMs are deciding.
        member.act("player", "attendance", response="going")
        blocked(lambda: away.act("player", "approve", team="home", candidateIds=["pat"]))
        member.act("player", "attendance", response="out")
        # A simultaneous final signature for two interested players cannot fill the seventh spot twice.
        def sign(pair):
            gm, name = pair
            try:
                service.user(gm).act("player", "approve", team="home", candidateIds=[name])
                return True
            except HTTPError as error:
                assert error.code in (400, 409), error.code
                return False
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(sign, [("away", "pat"), ("home", "jamie")]))
        assert sum(results) == 1
        view = home.call("/api/state")
        assert headcount(view, "home") == 7
        assert len(view["game"]["singleGameSubstitutes"]) == 1
        assert not view["game"].get("outcome")
        pat = service.user("pat")
        raw = pat.call(first["download"])
        message = BytesParser(policy=policy.default).parsebytes(raw)
        assert message["Subject"] and message["To"] and message.get_body()
        blocked(lambda: service.user("jamie").call(first["download"]))
    with service.running():
        view = service.user("home").call("/api/state")
        assert headcount(view, "home") == 7
        assert len(view["game"]["singleGameSubstitutes"]) == 1
        assert len(service.user("pat").offers("player")) == 1
    print("PASS one-tap RSVP, invitation before GM votes, seventh spot concurrency and restart")


def test_exact_rating_and_away_team(command, directory):
    service = Service(command, directory)
    with service.running():
        home, away = service.user("home"), service.user("away")
        assert headcount(away.call("/api/state"), "away") == 5
        away.act("player", "open", team="away")
        for name in ("pat", "jamie", "riley"):
            assert service.user(name).offer("player")
        assert not service.user("erin").offers("player")  # same league, wrong rating
        pat = service.user("pat")
        note = pat.offer("player")
        blocked(lambda: service.user("jamie").act("player", "interested", team="away", offerId=note["offerId"]))
        blocked(lambda: home.act("player", "approve", team="away", candidateIds=["pat"]))
        for name in ("pat", "jamie"):
            interested(service, "away", name)
            home.act("player", "approve", team="away", candidateIds=[name])
            away.act("player", "approve", team="away", candidateIds=[name])
        assert headcount(away.call("/api/state"), "away") == 7
        assert len(away.call("/api/state")["game"]["singleGameSubstitutes"]) == 2
        assert all(s["team"] == "Otters" for s in away.call("/api/state")["game"]["singleGameSubstitutes"])
        assert headcount(home.call("/api/state"), "home") == 6
    print("PASS both host teams, equal-rating interest invitations across leagues and two open places")


def test_withdraw_interest(command, directory):
    service = Service(command, directory)
    with service.running():
        home, away, pat = (service.user(who) for who in ("home", "away", "pat"))
        home.act("player", "open", team="home")
        invite = interested(service)
        home.act("player", "approve", team="home", candidateIds=["pat"])
        pat.act("player", "pass", team="home", offerId=invite["offerId"])
        assert pat.offer("player")["status"] == "passed"
        blocked(lambda: away.act("player", "approve", team="home", candidateIds=["pat"]))
        pat.act("player", "interested", team="home", offerId=invite["offerId"])
        one = away.act("player", "approve", team="home", candidateIds=["pat"])
        assert headcount(one, "home") == 6 and not one["game"]["singleGameSubstitutes"]
        both = home.act("player", "approve", team="home", candidateIds=["pat"])
        assert headcount(both, "home") == 7 and pat.offer("player")["status"] == "accepted"
        blocked(lambda: pat.act("player", "pass", team="home", offerId=invite["offerId"]))
    print("PASS withdrawal clears the pending signature; renewed interest needs both GMs")


def test_field_with_forfeit(command, directory):
    service = Service(command, directory)
    with service.running():
        home, away = service.user("home"), service.user("away")
        home.act("player", "open", team="home")
        interested(service)
        home.act("player", "approve", team="home", candidateIds=["pat"])
        away.act("player", "deny", team="home", candidateIds=["pat"])
        assert headcount(home.call("/api/state"), "home") == 6
        assert not home.call("/api/state")["game"].get("outcome")
        args = dict(team="home", candidateIds=["pat"])
        blocked(lambda: away.act("player", "forfeit-preview", **args))
        preview = home.act("player", "forfeit-preview", **args)["forfeitPreview"]
        assert "Herons" in preview["message"] and "Otters" in preview["message"]
        assert not home.call("/api/state")["game"].get("outcome")
        blocked(lambda: home.act("player", "field-forfeit", **args))
        # A full team cannot confirm even a valid, previously issued warning.
        member = service.user("h7")
        member.act("player", "attendance", response="going")
        blocked(lambda: home.act("player", "field-forfeit", **args, confirmation=preview["token"]))
        member.act("player", "attendance", response="out")
        preview = home.act("player", "forfeit-preview", **args)["forfeitPreview"]
        final = home.act("player", "field-forfeit", **args, confirmation=preview["token"])
        result = final["game"]["outcome"]
        assert (result["loser"], result["winner"], result["homeScore"], result["awayScore"]) == ("Herons", "Otters", 0, 1)
        assert final["game"]["singleGameSubstitutes"][0]["status"] == "forfeitAppearance"
        assert headcount(final, "home") == 7
        assert len(final["game"]["singleGameSubstitutes"]) == 1
        member.act("player", "attendance", response="going")
        assert home.call("/api/state")["game"]["outcome"] == result
    with service.running():
        state = service.user("away").call("/api/state")
        assert state["game"]["outcome"]
        assert len(state["game"]["singleGameSubstitutes"]) == 1
    print("PASS decline and preview leave record alone, explicit owner election, live headcount and durable forfeit")


def test_goalie_worker(command, directory):
    service = Service(command, directory, offer_seconds=4)
    with service.running():
        sick, taylor, blake, jules = [service.user(p) for p in ("sick", "taylor", "blake", "jules")]
        sick.act("goalie", "open")
        initial = taylor.offer("goalie")
        assert not jules.offers("goalie")
        # Do not make any API request during the first offer's expiry.
        time.sleep(5.5)
        replacement = blake.offer("goalie")
        coord = service.user("coord")
        pending = coord.call("/api/state")
        assert pending["game"]["assignedGoalie"] is None
        assert [c["id"] for c in pending["workflows"]["goalie"]["candidates"]] == ["blake", "jules"]
        blocked(lambda: taylor.act("goalie", "accept", offerId=initial["offerId"]))
        blake.act("goalie", "accept", offerId=replacement["offerId"])
        filled = coord.call("/api/state")
        assert filled["workflows"]["goalie"]["status"] == "filled"
        assert filled["game"]["assignedGoalie"] == "Blake Chen"
        assert not filled["workflows"]["goalie"]["candidates"]
        assert not jules.offers("goalie")
    print("PASS sick goalie self-report, rating-first offers, timed fallback and stale reply")


def test_no_sub_available(command, directory):
    service = Service(command, directory)
    with service.running():
        coord = service.user("coord")
        coord.act("goalie", "open")
        for name in ("taylor", "blake", "jules"):
            recipient = service.user(name)
            offer = recipient.offer("goalie")
            recipient.act("goalie", "pass", offerId=offer["offerId"])
        state = coord.call("/api/state")
        assert state["workflows"]["goalie"]["status"] == "exhausted"
        assert not state["workflows"]["goalie"]["candidates"]
        assert state["game"]["assignedGoalie"] is None
        assert [m["type"] for m in state["inbox"]].count("escalation") == 1
    with service.running():
        state = service.user("coord").call("/api/state")
        assert not state["workflows"]["goalie"]["candidates"]
        assert [m["type"] for m in state["inbox"]].count("escalation") == 1
    print("PASS exhausted goalie pool alerts the coordinator once, including after restart")


def test_cutoff(command, directory):
    service = Service(command, directory, offer_seconds=120, game_seconds=5)
    with service.running():
        coord = service.user("coord")
        coord.act("goalie", "open")
        taylor = service.user("taylor")
        offer = taylor.offer("goalie")
        eventually(lambda: coord.call("/api/state")["workflows"]["goalie"]["status"] == "closed", 8)
        assert not coord.call("/api/state")["workflows"]["goalie"]["candidates"]
        blocked(lambda: taylor.act("goalie", "accept", offerId=offer["offerId"]))
        assert not service.user("blake").offers("goalie")
    print("PASS coordinator records call, cutoff closes vacancy and stops outreach")


def test_site_assets(command, directory):
    repository = Path(__file__).resolve().parents[3]
    frontend = repository / "frontend" / "src"
    font_root = repository / "prototypes" / "obhl-web-assets" / "fonts"
    site_files = [
        "styles/theme.css", "styles/obi.css", "index.css",
        "components/PublicLayout.css", "components/common/UserPill.css",
        "components/user/Dashboard.css", "components/gm/GMTeam.css",
        "components/coordinator/Coordinator.css", "assets/images/buzzard-logo.png",
        "assets/images/buzzard-banner.png", "assets/images/Hg5oI1.jpg",
    ]
    service = Service(command, directory)
    with service.running():
        client = Browser(service.base)
        for name in site_files:
            assert client.call("/site/" + name) == (frontend / name).read_bytes(), name
        for font in [font_root / "fonts.css", *font_root.glob("*.ttf")]:
            assert client.call("/fonts/" + font.name) == font.read_bytes(), font.name
    print("PASS installed app serves the league styles, original images, and offline font files")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("launcher", help="Path to the executable generated by Gradle installDist")
    launcher = str(Path(parser.parse_args().launcher).resolve(strict=True))
    for test in (test_attendance_and_race, test_exact_rating_and_away_team, test_withdraw_interest, test_field_with_forfeit, test_goalie_worker, test_no_sub_available, test_cutoff, test_site_assets):
        with tempfile.TemporaryDirectory() as directory:
            test(launcher, directory)


if __name__ == "__main__":
    main()
