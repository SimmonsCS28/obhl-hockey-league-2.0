"""Loopback-only smoke test for the synthetic attendance server. Uses only Python's standard library."""
import contextlib
import http.cookiejar
import re
import select
import subprocess
import sys
from pathlib import Path
import tempfile
import urllib.error
import urllib.parse
import urllib.request

@contextlib.contextmanager
def server(data):
    process = subprocess.Popen(
        ["java", "-cp", sys.argv[1], "com.obhl.attendance.demo.Main", "0", data],
        stdout=subprocess.PIPE, text=True)
    try:
        assert select.select([process.stdout], [], [], 15)[0], "Server did not start"
        match = re.search(r'http://127\.0\.0\.1:\d+', process.stdout.readline())
        assert match, "Missing loopback address"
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
        b.post("/rsvp", choice="OUT", status=409)
        b.post("/persona", persona="AWAY_GM")
        assert "Rory Chen" in b.html and "Kai Lin" not in b.html
        b.post("/persona", persona="AWAY_PLAYER")
        assert "<table" not in b.html and "Rory Chen" not in b.html
        b.post("/rsvp", game=2, choice="OUT")
        assert "aria-pressed='true'" in b.html and count(b.html, "OTTERS") == 0
    snapshot = Path(data) / "attendance.properties"
    with snapshot.open("a") as file:
        file.write("\nrsvp.2.HERONS.101=UNDECIDED\n")
    with server(data) as base:
        b = Browser(base)
        assert count(b.get()) == 7, "Saved home response was lost over restart"
        assert "No reply" in b.get(2) and count(b.html) == 0
        assert "rsvp.2.HERONS.101=" not in snapshot.read_text()
        b.post("/persona", game=2, persona="HOME_GM")
        assert re.search(r"Avery Park</td>.*?</td><td><span[^>]+>No reply", b.html)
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
        assert count(b.html) == 7 and "aria-live='polite'>Going" in b.html
        before = snapshot.read_bytes()
        b.post("/rsvp", game=1, choice="OUT")
        assert "Attendance closed at puck drop." in b.html and "aria-live='polite'>Going" in b.html
        assert count(b.html) == 7 and snapshot.read_bytes() == before
        b.post("/persona", game=1, persona="HOME_GM")
        assert "aria-current='page' href='/?game=1'" in b.html and count(b.html) == 7
        b.post("/rsvp", game=1, choice="OUT", status=409)
        b.post("/persona", game=1, persona="HOME_PLAYER")
        assert count(b.post("/rsvp", game=2, choice="GOING")) == 1

    with snapshot.open("a") as file:
        file.write("\ngame.2=2000-01-08T01:00:00Z\n")
    with server(data) as base:
        b = Browser(base)
        assert "aria-current='page' href='/?game=2'" in b.get(None) and "name='choice'" not in b.html
        assert count(b.html) == 1 and "Attendance closed at puck drop." in b.html
print("HTTP checks passed for role privacy, 6-to-7 RSVP, replay, game isolation, stale tabs, invalid writes, restart and puck-drop rollover")
