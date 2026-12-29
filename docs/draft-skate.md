# Draft skate ratings

Before a draft, the GMs rate the players who are new to the league at a draft skate. The commissioner runs it from **Admin → Draft Skate**, the GMs rate from a link, and the draft setup wizard imports the averages.

## How it goes

1. **Add the registration file.** Only rows that answered Yes to "New to the league?" go on the sheet. A newer file adds people and corrects names and positions. It never removes anybody, because their ratings would go too.
2. **Give everybody a jersey color and number.** They show on every GM's page within about five seconds. The page warns when two players have the same jersey. Tick **Absent** for whoever isn't there.
3. **Send the GMs the link.** Everybody opens the same link, types their name and gets a page of their own. No sign-in, because nobody has the GM role until the draft is finalized. The same name can't be used twice.
4. **A GM can add somebody who isn't on the list.** New players sometimes sign up as returning, or come without being on the file. **Add a player who isn't on the list**, at the bottom of a GM's page, takes their name, position and jersey, and every GM can rate them. The commissioner's page shows who added them, and can take them off again. The same name or a jersey somebody else is wearing is refused.
5. **The GMs rate from 1 to 10 and finalize.** A finalized page is read-only until the commissioner reopens it. Ratings made without reception are kept on the phone and sent once it is back.
6. **Import into the draft.** The wizard's **Registration** step asks whether to import the ratings or skip them. Importing lists everybody with their jersey and average. Change any rating, then **Finalize ratings**. The player pool uses those.

The skate ends by itself when that league's next draft is finalized. Its links stop working and the page starts over.

## Rules worth knowing

- A skate belongs to a league, not a season, because the new season is often not on the site yet. A league has one going at a time.
- The commissioner's page follows the draft's own rule: only that league's commissioner, and being a site admin isn't enough.
- An average counts every GM's saved ratings, finalized or not. The wizard names the GMs who haven't finalized. It is rounded to a whole number and a half goes up. Ratings for somebody who is absent don't count.
- Ratings are matched to the draft's registration file by email and name together, then by email, then by name for new players only. Somebody a GM added has no email, so they are matched by name alone, even when they signed up as returning: being at the skate is what makes them new. Their skate rating replaces any rating they had, and the review shows the old one next to it. Two people in the file with that name are left unmatched. The wizard names anybody who was rated but isn't in the file.
- Import before the board is created. After that, rate players on the board.
- Jerseys are never written to the draft. A GM's page never shows emails, averages or other GMs.
- Ages come from a birth date column in the registration file (Birth Date, Date of Birth, DOB, Birthday, or an Age column), and otherwise from the birth date on the player's profile, matched by email. DaySmart's "Date" column is when they signed up and is never read as a birth date. Only the age is kept or shown, never the birth date.
- Whoever has a GM's own link can change that GM's ratings, so the page asks "Are you …?" on a new device. **Copy their link** is for a GM who lost their page.

## Deploying

Apply `database/migrations/084_draft_skates.sql` before starting the new league-service and api-gateway. It only adds tables. Adding players at the skate and showing ages needs `085_draft_skate_added_players_and_ages.sql` as well, which adds two columns. The public calls are under `/api/v1/auth/draft-skate`, which the current Nginx and security rules already let through.

## Checking it locally

With a local stack and the multi-league seed running:

```sh
python scripts/local/check-draft-skate.py http://127.0.0.1:8000
```
