"""Loopback-only smoke test for the synthetic attendance server. Uses only Python's standard library."""
import contextlib
import http.cookiejar
import re
import subprocess
import sys
from pathlib import Path
import tempfile
import urllib.error
import urllib.parse
import urllib.request

@contextlib.contextmanager
def server(data, now=""):
    process = subprocess.Popen(
        ["java", "-cp", sys.argv[1], "com.obhl.attendance.demo.Main", "0", data, now],
        stdout=subprocess.PIPE, text=True)
    try:
        match = re.search(r'http://127\.0\.0\.1:\d+', process.stdout.readline())
        assert match, "Server did not start"
        yield match.group()
    finally:
        process.terminate()
        process.wait(timeout=10)

class Browser:
    def __init__(self, base):
        self.base = base
        self.client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        self.html = ""
    def get(self, game=1):
        path = "/" if game is None else f"/?game={game}"
        with self.client.open(self.base + path, timeout=5) as reply:
            self.html = reply.read().decode()
        return self.html
    def context(self):
        return re.search(r"name='context' value='([^']+)'", self.html).group(1)
    def post(self, path, game=1, status=200, origin=None, **fields):
        body = urllib.parse.urlencode(dict(game=game, context=self.context()) | fields).encode()
        req = urllib.request.Request(self.base + path, data=body, headers={"Origin": origin or self.base})
        try:
            with self.client.open(req, timeout=5) as reply:
                assert reply.status == status
                self.html = reply.read().decode()
        except urllib.error.HTTPError as error:
            assert error.code == status, error
        return self.html

def count(page, team="HERONS"):
    return int(re.search(rf"data-team='{team}' data-going='(\d+)'", page).group(1))

def reply_of(page, player):
    """The reply shown in one player's row of the GM roster."""
    return re.search(rf"{player}</td><td><span[^>]+>[^<]+</span></td><td><span[^>]+>([^<]+)", page).group(1)

# Open a season written by #125 (d75c476). Cameron Field, the former eighth Otter,
# was Going. Both GMs are now rostered for the first time and have not answered.
with tempfile.TemporaryDirectory(prefix="obhl-attendance-upgrade-") as data:
    snapshot = Path(data) / "attendance.properties"
    seed = Path(__file__).parent / "fixtures" / "attendance-125.properties"
    snapshot.write_bytes(seed.read_bytes())
    with server(data, "2026-12-18T17:00:00Z") as base:
        b = Browser(base)
        b.get()
        for persona, name, team, account in (("AWAY_GM", "Morgan Lane", "OTTERS", 209),
                                              ("HOME_GM", "Casey Bell", "HERONS", 109)):
            page = b.post("/persona", persona=persona)
            assert reply_of(page, name) == "No reply" and count(page, team) == 6
            assert page.count("Are you playing Sat, Dec 19 at 7:00 PM CST?") == 1
            assert count(b.post("/rsvp", choice="GOING"), team) == 7
            saved = snapshot.read_text()
            assert f"rsvp.1.{team}.{account}=GOING" in saved
            assert "rsvp.1.OTTERS.208=GOING" in saved and "rsvp.1.HERONS.108=" not in saved
    # Early #131 previews also stored local mail under the reused IDs. It has no provenance.
    with snapshot.open("a") as file:
        for retired in (108, 208):
            file.write(f"\nemail.{retired}.1.subject=Earlier inbox {retired}\nemail.{retired}.1.body=Saved locally\n")
    with server(data, "2026-12-18T17:00:00Z") as base:
        b = Browser(base)
        b.get()
        for persona, name in (("AWAY_GM", "Morgan Lane"), ("HOME_GM", "Casey Bell")):
            page = b.post("/persona", persona=persona)
            assert reply_of(page, name) == "Going"
            assert page.count("Are you playing Sat, Dec 19 at 7:00 PM CST?") == 1
            assert "Earlier inbox" not in page
    assert all(f"email.{old}.1.subject=Earlier inbox {old}" in snapshot.read_text() for old in (108, 208))

with tempfile.TemporaryDirectory(prefix="obhl-attendance-test-") as data:
    with server(data) as base:
        b = Browser(base)
        assert count(b.get()) == 6 and "<table" not in b.html
        assert "No reply" in b.html and "Undecided" not in b.html and "Maybe" not in b.html
        assert "obi-wordmark-top" in b.html and "obi-gd-title" in b.html
        for resource, mimetype in [("/site.css","text/css"), ("/assets/images/buzzard-logo.png","image/png"),
                                   ("/assets/images/buzzard-full.jpg","image/jpeg"), ("/brand/fonts/fonts.css","text/css"),
                                   ("/brand/fonts/Saira_400Regular.ttf","font/ttf"),
                                   ("/brand/fonts/SairaCondensed_900Black.ttf","font/ttf")]:
            with b.client.open(base + resource, timeout=3) as asset:
                assert asset.headers.get_content_type() == mimetype and len(asset.read()) > 100

        assert b.html.count("type='submit' name='choice'") == 2
        assert "data-team='OTTERS'" not in b.html
        b.post("/rsvp", choice="UNDECIDED", status=400)
        assert "No reply" in b.get()
        assert "Kai Lin" not in b.html and "Rory Chen" not in b.html
        assert "Sun Prairie Ice Arena" in b.html and re.search(r"7:00 PM C[DS]T", b.html)
        assert count(b.post("/rsvp", choice="GOING")) == 7
        assert count(b.post("/rsvp", choice="GOING")) == 7
        assert count(b.get(2)) == 0
        assert count(b.get(1)) == 7
        b.post("/rsvp", choice="OUT", origin="http://invalid.example", status=403)
        b.post("/rsvp", choice="OUT", account="105", status=400)
        stale = b.context()
        b.post("/persona", persona="HOME_GM")
        assert "Kai Lin" in b.html and "Rory Chen" not in b.html and "Confirmed sub" in b.html
        b.post("/rsvp", choice="OUT", context=stale, status=403)
        # The GM plays, so they answer for themselves and are counted.
        assert "Casey Bell</td>" in b.html and count(b.html) == 7
        assert count(b.post("/rsvp", choice="GOING")) == 8
        assert reply_of(b.html, "Casey Bell") == "Going"
        # They also answer for a player who texted them, on their own roster only.
        assert count(b.post("/rsvp", skater="101", choice="OUT")) == 7
        assert reply_of(b.html, "Avery Park") == "Out"
        assert count(b.post("/rsvp", skater="101", choice="GOING")) == 8
        for outsider in ("201", "190", "351"):
            b.post("/rsvp", skater=outsider, choice="OUT", status=409)
        b.post("/rsvp", skater="", choice="OUT", status=400)
        assert count(b.post("/rsvp", choice="OUT")) == 7 and count(b.html, "OTTERS") == 7
        b.post("/persona", persona="AWAY_GM")
        assert "Rory Chen" in b.html and "Kai Lin" not in b.html
        b.post("/persona", persona="AWAY_PLAYER")
        assert "<table" not in b.html and "Rory Chen" not in b.html and "Answer for a player" not in b.html
        b.post("/rsvp", game=1, skater="202", choice="OUT", status=409)
        b.post("/rsvp", game=2, choice="OUT")
        assert "aria-pressed='true'" in b.html and count(b.html, "OTTERS") == 0
    snapshot = Path(data) / "attendance.properties"
    with snapshot.open("a") as file:
        # A retired value and a blank both mean no reply. Neither may stop the site from opening.
        file.write("\nrsvp.2.HERONS.101=UNDECIDED\nrsvp.2.HERONS.102=\n")
    with server(data) as base:
        b = Browser(base)
        assert count(b.get()) == 7, "Saved home response was lost over restart"
        assert "No reply" in b.get(2) and count(b.html) == 0
        assert "rsvp.2.HERONS.10" not in snapshot.read_text()
        b.post("/persona", game=2, persona="HOME_GM")
        assert reply_of(b.html, "Avery Park") == "No reply" and reply_of(b.html, "Lee Rowan") == "No reply"
        b.post("/persona", game=2, persona="AWAY_PLAYER")
        assert "dash-commit-status--declined' aria-live='polite'>Out" in b.html

    # Resume the same saved season after game one, with Avery's Going still recorded.
    with snapshot.open("a") as file:
        file.write("\ngame.1=2000-01-01T01:00:00Z\n")
    with server(data) as base:
        b = Browser(base)
        assert "aria-current='page' href='/?game=2'" in b.get(None)
        assert "Attendance closed" not in b.html and "name='choice'" in b.html
        assert "Attendance closed at puck drop." in b.get(1) and "name='choice'" not in b.html
        assert count(b.html) == 7 and "aria-live='polite'>Going" in b.html and "role='alert'" not in b.html
        before = snapshot.read_bytes()
        b.post("/rsvp", game=1, choice="OUT")
        assert "Attendance closed at puck drop." in b.html and "aria-live='polite'>Going" in b.html
        assert count(b.html) == 7 and snapshot.read_bytes() == before
        assert "Not saved. The game has started." in b.html
        assert "You tapped Out after puck drop. Your saved answer is still Going." in b.html
        assert "role='alert'" not in b.get(1), "The message is for that tap only"
        b.post("/rsvp", game=1, choice="GOING")
        assert "role='alert'" not in b.html, "Going was already saved, so nothing was lost"
        b.post("/rsvp", game=1, skater="102", choice="OUT", status=409)
        b.post("/rsvp", game=1, skater="102", choice="GOING", status=409)
        b.post("/persona", game=1, persona="HOME_GM")
        assert "aria-current='page' href='/?game=1'" in b.html and count(b.html) == 7
        assert "Answer for a player" not in b.html and "name='choice'" not in b.html
        b.post("/rsvp", game=1, skater="102", choice="OUT")
        assert count(b.html) == 7 and snapshot.read_bytes() == before
        assert "You tapped Out for Lee Rowan after puck drop. Their saved answer is still Going." in b.html
        b.post("/persona", game=1, persona="HOME_PLAYER")
        assert count(b.post("/rsvp", game=2, choice="GOING")) == 1

    with snapshot.open("a") as file:
        file.write("\ngame.2=2000-01-08T01:00:00Z\n")
    with server(data) as base:
        b = Browser(base)
        assert "aria-current='page' href='/?game=2'" in b.get(None) and "name='choice'" not in b.html
        assert count(b.html) == 1 and "Attendance closed at puck drop." in b.html
        b.post("/persona", game=2, persona="HOME_GM")
        b.post("/rsvp", game=2, choice="GOING")
        assert "You tapped Going after puck drop. You have no saved answer for this game." in b.html
        assert reply_of(b.html, "Casey Bell") == "No reply" and count(b.html) == 1

# A fixed clock walks one season from midweek to the last three hours before Saturday's 7 PM game.
with tempfile.TemporaryDirectory(prefix="obhl-attendance-test-") as data:
    snapshot = Path(data) / "attendance.properties"
    with server(data, "2026-12-16T18:00:00Z") as base:
        b = Browser(base)
        assert count(b.get()) == 6 and "Sat, Dec 19" in b.html and "Emails to" not in b.html
        b.post("/rsvp", choice="OUT")
        b.post("/persona", persona="HOME_GM")
        assert "Emails to" not in b.html, "An early Out should not alert the GM"
        assert count(b.post("/rsvp", skater="101", choice="GOING")) == 7

    # Someone who answered has left the roster. Their saved reply stays and nobody else is affected.
    with snapshot.open("a") as file:
        file.write("\nrsvp.1.HERONS.199=GOING\n")
    for _ in range(2):  # The restart on the same day must not remind anyone twice.
        with server(data, "2026-12-18T17:00:00Z") as base:
            b = Browser(base)
            assert count(b.get()) == 7 and "Emails to" not in b.html, "Avery has answered"
            b.post("/persona", persona="HOME_GM")
            assert b.html.count("Are you playing Sat, Dec 19 at 7:00 PM CST?") == 1, "Casey has not answered"
    assert "rsvp.1.HERONS.199=GOING" in snapshot.read_text()

    with server(data, "2026-12-19T23:00:00Z") as base:
        b = Browser(base)
        b.get()
        assert count(b.post("/rsvp", choice="OUT")) == 6
        assert "is out for" not in b.html, "Players do not see the GM's alert"
        b.post("/rsvp", choice="OUT")
        b.post("/persona", persona="HOME_GM")
        assert b.html.count("Avery Park is out for Sat, Dec 19 at 7:00 PM CST") == 1
        assert "at 5:00 PM CST. Herons now have 6 going. The target is 7." in b.html
        b.post("/rsvp", skater="102", choice="OUT")
        assert count(b.html) == 5 and b.html.count("is out for") == 1, "GMs are not told about their own change"
        b.post("/persona", persona="AWAY_GM")
        assert "is out for" not in b.html, "The opposing GM does not see the alert"
print("HTTP checks passed for role privacy, 6-to-7 RSVP, replay, game isolation, stale tabs, invalid writes, restart, puck-drop rollover, "
      "roster changes, GM answers, late-Out alerts and day-before reminders")
