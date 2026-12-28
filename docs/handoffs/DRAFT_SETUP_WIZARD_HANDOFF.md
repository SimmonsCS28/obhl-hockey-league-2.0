# Handoff: draft setup wizard

> **Done.** The design was approved and built into the wizard on 2026-12-27. What follows is the brief as it was written before that, so "today" below means the old screens.

## What we need

A design for the seven steps that take a league commissioner from nothing to a draft board that is ready to use. It lives in the Draft Tool (`/admin?tab=draft`) and shows whenever no board is open.

The wizard is built and works. It never had a design: it was put together from the draft board's buttons, inputs and rows. Please keep the steps and the rules, and rethink how each page looks and explains itself.

**Who uses it:** one commissioner for each league, two or three times a year, on a laptop. They know hockey and their players. They do not remember how this tool works, because the last time was months ago.

**The board itself is not part of this.** It was redesigned already and the wizard should look like it belongs to it.

## The problems to solve

1. **It has to explain itself.** In the first real test, the commissioner could not tell what "Draw teams now" does, which name in a buddy row is the registered one, or what "No" would do. We added ⓘ help for these. A page that does not need the ⓘ is better.
2. **What is left to do is easy to miss.** When Next is off, the reason is a small grey line at the bottom left, far from Next and from the thing that needs fixing.
3. **Matching a buddy name takes long eye travel.** What the player typed is at the far left and the registered name at the far right, about 600px apart, for 20 or more rows. The two need to read as one comparison.
4. **Long lists of equal-looking rows.** About 110 people, 20 to rate, 20 names to confirm. Finished and unfinished rows look nearly the same.
5. **Each number must match the list under it.** An earlier version said "22 to confirm" above a button for 21, because one name fitted two people. Those are two lists now, each with its own count. Please keep it that way.

## Rules that are already decided

- Only the league's own commissioner can run its draft. A site admin who is not the commissioner sees why it will not start.
- One draft at a time for each league. A season that has been drafted cannot be drafted again.
- A step cannot be left until it is settled. Finished steps can be reopened at any time.
- Everything saves by itself once a file has been added. Setup can be left and picked up later.
- **There must be exactly one GM for each team.** Next stays off for fewer or more.
- A rating can stay blank. Ratings run from 1 to 10. DaySmart's "level" is the player's own opinion and is never used as our rating.
- Referees are marked from their role on the site. The commissioner can change it for this draft.
- A buddy name is only linked when it matches exactly or the commissioner says so. A suggestion nobody confirmed links nobody, and it does not block the next step.
- Two people asking for each other is a **pair**. One person asking is a **one-way request**, which the commissioner decides on the board.

## The steps and their states

| Step | What happens | States to draw |
|---|---|---|
| **1. League and season** | Pick a league, then an open season or add a new one. | One league; several leagues; no open season; adding a season; a draft already in progress; season already drafted; not a commissioner; reopened after the file is in, when it can no longer change |
| **2. Teams** | 2 to 14 teams. Names and jersey colours are optional. | 10 teams; 14 teams |
| **3. Registration** | Choose or drop the DaySmart file. | Empty; reading; loaded, with counts; wrong file; goalies in the file; replacing it with a newer file |
| **4. Check players** | **Needs a look** lists only what a person must settle. **Everyone** lists all, with search. | Nothing to do; missing or repeated email; same person as before under a new email; new or returning not answered; no rating; two players with one name; someone taken out, with undo |
| **5. GMs** | Last season's GMs start ticked. Add anyone else who signed up or whom the site knows. Give each a team, or draw at random. | 9 of 10; 10 of 10; 11 of 10; teams drawn; last season's GM who did not sign up; searching for someone |
| **6. Buddies** | Settle the names players typed. | See below |
| **7. Create the board** | A summary, and what is still open but allowed. | Nothing open; ratings and names still open; creating; failed |

### Buddies in detail

Players type these names themselves, so there are four kinds:

| Kind | Example | What the commissioner does |
|---|---|---|
| Exact match | "Edward Dunmore" | Nothing. Kept out of the way, can be looked up. |
| One likely person | "Ed Dunmore" could be Edward Dunmore | Yes or No. "Yes to all" for the whole list. |
| More than one person | "Ted Marsh", and two Theodore Marshes signed up | Picks one. Today only the email tells them apart. |
| Nobody | "Hank Burrows" | Picks someone, or leaves it. They may sign up later. |

- When one answer held several names or a remark, the row also shows the whole answer: Felicia Oakhurst wrote "Phil Petraglea, Scott Nobody :)".
- After **No**, nobody is linked, and a list of everyone appears in case the commissioner knows who was meant.
- Every answer can be changed until the board is created. Please show a mix of answered and open rows.

## Constraints

- **Laptop first:** 1280 and 1440 wide. It must still work at 768 and 390, without polish.
- The admin menu (236px) and top bar stay. Back and Next stay in view while the page scrolls.
- The top bar's League and Session menus do nothing on this page. They cannot be removed, so the wizard's own league choice has to be clearly the one that counts.
- **Tokens only:** `frontend/src/styles/theme.css`. Headings use Saira Condensed, body text Saira. Holiday themes change `--obi-accent`, so the accent cannot be the only sign of done, wrong or chosen.
- Text at 12px in the muted colour carries real information today (position, email, who wrote it). Please make it easier to read.
- **CSS is not scoped.** New class names start with `obi-setup-`.
- The ⓘ is the shared `SectionTip`: five lines at most, 14 words each.

## Please send back

- Every step at 1440, with steps 4, 5 and 6 also at 1280.
- For step 6: untouched, half answered, one row after No, and all done.
- For step 5: 9 of 10, 10 of 10 with teams drawn, and the explanation of the draw.
- The "cannot go on yet" state as one pattern used by every step.
- Final wording wherever it differs from today's.
- A short README: measurements, tokens, and anything that behaves differently from this brief.

## Not part of this

The board, auto-draft, the live draft page GMs watch, who can be a commissioner, and goalies.

---

## For the build, not for Design

- Rules and wording of what blocks a step: `frontend/src/components/admin/draft/draftSetup.js` (`blocker`, `findProblems`, `buddyRequests`), tested in `frontend/tests/draftSetup.test.js`.
- Screens: `DraftSetupWizard.jsx` (steps 1, 2, 3 and 7), `DraftSetupPeople.jsx` (4, 5 and 6), `DraftSetup.css`.
- Screenshots use made-up people only. The real registration file must never go into this repo or a design.
