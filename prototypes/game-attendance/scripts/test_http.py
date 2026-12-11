"""Loopback-only smoke test for the synthetic attendance server. Uses only Python's standard library."""
import contextlib
import http.cookiejar
import re
import select
import subprocess
import sys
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
        with self.client.open(f"{self.base}/?game={game}", timeout=5) as reply:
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

def home_count(page):
    return int(re.search(r"<span>Herons</span><strong>(\d+)</strong>", page).group(1))

with tempfile.TemporaryDirectory(prefix="obhl-attendance-test-") as data:
    with server(data) as base:
        b = Browser(base)
        assert home_count(b.get()) == 6 and "<table>" not in b.html
        assert "Kai Lin" not in b.html and "Rory Chen" not in b.html
        assert "Sun Prairie Ice Arena" in b.html and re.search(r"7:00 PM C[DS]T", b.html)
        assert home_count(b.post("/rsvp", choice="GOING")) == 7
        assert home_count(b.post("/rsvp", choice="GOING")) == 7
        assert home_count(b.get(2)) == 0
        assert home_count(b.get(1)) == 7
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
        assert "<table>" not in b.html and "Rory Chen" not in b.html
        b.post("/rsvp", game=2, choice="UNDECIDED")
        assert "aria-pressed='true'" in b.html and home_count(b.html) == 0
    with server(data) as base:
        b = Browser(base)
        assert home_count(b.get()) == 7, "Saved home response was lost over restart"
        b.post("/persona", game=2, persona="AWAY_PLAYER")
        assert "undecided' aria-live='polite'>Undecided" in b.html
print("HTTP checks passed for role privacy, 6-to-7 RSVP, replay, game isolation, stale tabs, invalid writes and restart")
