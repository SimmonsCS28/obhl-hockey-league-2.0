/**
 * What the How To page teaches. Each topic is a video plus the same steps in writing.
 *
 * The video, its cover and the time each step starts live in src/assets/how-to under the topic's id, written
 * there by scripts/how-to-videos/build.cjs. Step names must match the video's (tests/howTo.test.js checks).
 * `tool` is the admin tool the topic is about, by the same name canOpenAdminTool uses. Topics without one are for
 * people who can't open Admin, so those are on a page of their own that needs no sign-in (PublicHowToPage).
 * `audience` is the group it's listed under. Its button shows to whoever canUseHowTo says.
 */
export const HOW_TO_TOPICS = [
    {
        id: 'draft-skate',
        audience: 'commissioner',
        title: 'Run a draft skate',
        summary: 'Let your GMs rate the new players at a skate, then use those ratings in the draft.',
        tool: 'draft-skate',
        path: '/admin?tab=draft-skate',
        open: 'Open Draft Skate',
        before: [
            'Download the registration report from DaySmart. CSV and Excel files both work.',
            'Only the league’s own commissioner can run its draft skate.',
        ],
        steps: [
            { name: 'Add the players', text: ['Drop in the registration file. Only the players who said they’re new to the league go on the list.', 'If more people sign up later, add a newer file. Jerseys and ratings are kept.'] },
            { name: 'Give out jerseys', text: ['Give each player a jersey color and number, so your GMs can tell who is who. You’ll see a warning if two players have the same jersey.', 'If someone doesn’t show up, tick “Absent”. The GMs won’t be asked to rate them.'] },
            { name: 'Send the link', text: ['Press “Copy the link” and send it to your GMs. They all get the same one, and nobody needs an account.'] },
            { name: 'GMs rate', text: ['Each GM types their name, then taps a number from 1 to 10 for each player. 10 is the best.', 'Ratings save by themselves, and other GMs can’t see them.'] },
            { name: 'Add a missing player', text: ['If a new player is on the ice but not on the list, any GM can add them. They press “Add a player who isn’t on the list” under their ratings, and fill in the name, position and jersey. The player shows up for every GM.', 'This often happens when someone signed up as a returning player. Use the name they registered with. That’s how their rating finds them in your draft.'] },
            { name: 'GMs finalize', text: ['When a GM is done, they press “Finalize my ratings”. After that they can’t change them, unless you reopen their page.'] },
            { name: 'Check progress', text: ['Your page shows how many players each GM has rated, who has finalized, and who added a player.', 'If a GM finalized too soon, press “Reopen” next to their name. If they lost their page, press “Copy their link” and send it to them.'] },
            { name: 'Use the ratings', text: ['When you set up your draft, add your file at the Registration step and press “Import the ratings”. Each rating is the average from your GMs, and you can change any of them.', 'Press “Finalize ratings” to put them in your draft. Do this before you create the board. After that, you rate players on the board itself.'] },
        ],
    },
    {
        id: 'draft-setup',
        audience: 'commissioner',
        title: 'Set up your draft',
        summary: 'Go from the DaySmart registration report to a draft board that’s ready for draft night.',
        tool: 'draft',
        path: '/admin?tab=draft',
        open: 'Open the Draft Tool',
        before: [
            'Download the registration report from DaySmart. CSV and Excel files both work, and you don’t need to clean it up.',
            'Only the league’s own commissioner can set up its draft.',
        ],
        steps: [
            { name: 'League and season', text: ['Press “Add a season” and type the time of year, such as Winter 2027. The season name fills itself in.', 'Add the first and last day, then press “Add it”.'] },
            { name: 'Teams', text: ['You start with as many teams as last season. Use minus or plus to change that.', 'Team names and jersey colors are only a start. You can change them later.'] },
            { name: 'Registration', text: ['Drop in the DaySmart file. Ratings from last season are filled in, and referees are marked for you.', 'If more people sign up later, add a newer file here. Your answers are kept.'] },
            { name: 'Check players', text: ['Some players have no rating yet. Rate the ones you know, from 1 to 10. You can rate the rest on the board later.', 'From here on everything saves by itself, so you can stop and come back.'] },
            { name: 'GMs', text: ['GMs from last season are already listed if they signed up again. If someone is missing, add them by name.', 'Press “Draw teams now” to give every GM a team at random. To change one, pick a different team in that GM’s row.'] },
            { name: 'Buddies', text: ['Players type a friend’s name when they sign up. Check that the site matched each name to the right person.', 'Press No if one is wrong. If the rest look right, press “Yes to all”.'] },
            { name: 'Create the board', text: ['Take one last look, then create the board. Nobody gets a message when you do.', 'It’s saved under Draft Tool, ready for draft night.'] },
        ],
    },
    {
        id: 'draft-night',
        audience: 'commissioner',
        title: 'Run draft night',
        summary: 'Fill the teams by hand or with auto-draft, then put them on the site.',
        tool: 'draft',
        path: '/admin?tab=draft',
        open: 'Open the Draft Tool',
        before: [
            'Finish your draft setup first, so your board is ready.',
            'Only the league’s own commissioner can run its draft.',
        ],
        steps: [
            { name: 'Open the board', text: ['Your draft is waiting under Draft Tool. Press “Open the board”.', 'Everyone who signed up is in the pool on the left. Each GM is already on a team.'] },
            { name: 'Share it', text: ['To let your GMs follow along, open the “…” menu and choose “Share view link”. Create the link and copy it right away, because it’s only shown once.', 'Anyone with the link can watch, but only you can change the board.'] },
            { name: 'Fill in ratings', text: ['Anyone without a rating is saved as a 1. To find them, sort the pool by skill. No rating shows as a 0, at the top.', 'Choose “Detailed”, click the player, and pick a number.'] },
            { name: 'Place players', text: ['When a player is picked, drag them from the pool to their team. If they asked for a buddy, the board offers to bring them along.', 'After each pick the teams re-order, with the lowest skill average first. Made a mistake? Press “Undo”. Every change saves by itself.'] },
            { name: 'Auto-draft', text: ['You can place everyone by hand, or press “Auto-draft” and let the site fill the teams.', 'It evens out defense first, then forwards. Players you placed yourself stay put.'] },
            { name: 'Check the recap', text: ['The recap shows how close the teams are. Want different teams? Press “Try another mix” as often as you like.', 'Under “To check” is anything worth a look. Press “Fix” to see a swap. Nothing moves until you confirm it.'] },
            { name: 'Make changes', text: ['You can still move players by hand. For a trade, drag one player each way.', 'If someone signed up late, press “Add” to put them in the pool.'] },
            { name: 'Finish', text: ['When everyone agrees on the teams, press “Finalize draft” and confirm. Every team needs a GM first, and you can’t undo this.', 'Your teams and players are then on the site, and you can make your schedule.'] },
        ],
    },
    {
        id: 'schedule',
        audience: 'commissioner',
        title: 'Make your schedule',
        summary: 'Turn the rink’s ice times into a full season, with playoff weeks set aside.',
        tool: '/admin/schedule',
        path: '/admin/schedule',
        open: 'Open Schedule',
        before: [
            'Finish your draft first, so your teams are in place. You need an even number of teams.',
            'Have the Excel file with your ice times from the rink. You don’t need to change anything in it.',
        ],
        steps: [
            { name: 'Pick your season', text: ['Check that your own league’s season is picked. If it isn’t, choose it from the list.'] },
            { name: 'Add the ice times', text: ['Drop the rink’s file in the box, just as they sent it. If you don’t have one, download the template and fill it in.'] },
            { name: 'Check the weeks', text: ['The site works out the weeks from the dates. The last three are kept for playoffs.', 'In a full week, every team plays once. That’s 4 games with 8 teams, 5 with 10, and 6 with 12.', 'If it isn’t sure about a week, it asks you. The rink sometimes splits one week over two Fridays, for example.', 'Look down the list. If a week is wrong, press “Change weeks” to split it, or join it with the next one.'] },
            { name: 'Generate', text: ['Press “Generate Schedule”. The site sets every matchup, and shares out the early and late games.'] },
            { name: 'Check it', text: ['Nothing is saved yet. You can change a time, a rink or a team right in the list.', 'Playoff games say TBD for now. After the regular season, come back and press “Initialize Playoff Bracket” to fill them in.'] },
            { name: 'Save it', text: ['Press “Save Schedule”, confirm, and wait until it says “Saved”. Your games are on the public Schedule page right away.', 'Once it’s saved you can’t generate it again. You can still change single games or add weeks, then press “Save Changes”.'] },
        ],
    },
    {
        id: 'assignments',
        audience: 'commissioner',
        title: 'Staff your games',
        summary: 'Put goalies, referees and scorekeepers on each week’s games.',
        tool: 'assignments',
        path: '/admin?tab=assignments',
        open: 'Open Assignments',
        before: [
            'Make your schedule first, so your games are there.',
            'The lists only have people with that job in your league this season. If someone is missing, ask a site admin.',
        ],
        steps: [
            { name: 'Pick a week', text: ['Press the week’s number at the top. The goalie buttons only show when one week is picked.'] },
            { name: 'Pick the goalies', text: ['Press “Generate Proposed Assignments”. The site uses your full-time goalies, shares the games evenly, and skips anyone who marked themselves out that night.', 'A dashed box is a draft. Nobody has been emailed yet, so you can change any of them.'] },
            { name: 'Fill the open spots', text: ['If a spot is still open, pick a name yourself. The site never picks substitutes for you.', 'Anyone who’s out that night is grayed out, so you can’t pick them.', 'The team with the outline gets to choose its goalie. In the regular season that’s the team lower in the standings, and in the playoffs it’s the higher one. “Swap Teams” trades the two goalies.'] },
            { name: 'Email the goalies', text: ['Press “Send Confirmation Emails”. Each goalie gets a link to say yes or no, and it works for 7 days.', 'Full-time goalies who aren’t playing that week get an email too, so they aren’t left wondering.'] },
            { name: 'Check the replies', text: ['Open the page again later to see new replies. Green is a yes, red is a no, and amber means they haven’t answered.', 'For a no, pick someone else and press “Send Confirmation Emails” again. Only the new goalie gets one.'] },
            { name: 'Publish the week', text: ['Press the green “Publish” button. You’ll see everyone who’s about to get the final email. Scroll to the bottom and press “Send”.', 'Only goalies who said yes are published. If one more says yes later, publish again. Nobody gets the same email twice.', 'Each game’s preview page then shows its goalies.'] },
            { name: 'Approve volunteers', text: ['People can offer to be a goalie, referee or scorekeeper. Their names show at the top until you press “Approve” or “Decline”.', 'When you approve someone, the site emails them, and you can pick them for games right away. It doesn’t email anyone you decline.'] },
            { name: 'Add other staff', text: ['Pick a name for each referee and scorekeeper. It saves right away, and shows on the game’s preview page.', 'They don’t get an email from this page, so tell them yourself. To ask them by email first, use the Coordinator Console.'] },
        ],
    },
    {
        id: 'first-sign-in',
        audience: 'everyone',
        title: 'Sign in for the first time',
        summary: 'You already have an account. Here’s how to choose your password and get in.',
        path: '/forgot-password',
        open: 'Choose your password',
        before: [
            'Use the email address you gave when you registered for the league.',
            'Referees, scorekeepers and goalies who didn’t register as players may not have an account yet. If that’s you, ask your commissioner.',
        ],
        steps: [
            { name: 'Press “Log In”', text: ['Go to oldbuzzardhockey.com. On a phone, press the menu button first. On a wide screen, “Log In” is at the top right.'] },
            { name: 'Ask for a password', text: ['You don’t have a password yet, so press “Forgot Password?”. Then press “Email Me a Reset Link”.', 'Don’t press “Create Account”. You could end up with two accounts, and the new one won’t have your team.'] },
            { name: 'Type your email', text: ['Type the email address you registered with, and press “Send Reset Link”.'] },
            { name: 'Open the email', text: ['Press the link in it within one hour. After that, ask for a new one.', 'If it isn’t there in a few minutes, look in your spam folder. Then try another address you use. The site can’t tell you if an address isn’t on file, so if nothing comes, ask your commissioner which one they have.'] },
            { name: 'Choose a password', text: ['Make up a password with at least 8 characters. Type it twice, then press “Reset Password”.'] },
            { name: 'Sign in', text: ['Sign in with your email address and your new password. You land on your dashboard, with your next game, your last score and your schedule.', 'Next time, just press “Log In”.'] },
        ],
    },
    {
        id: 'gm-dashboard',
        audience: 'gm',
        title: 'Use your GM dashboard',
        summary: 'Name your team, set jersey numbers and ratings, reach your players, and scout your next game.',
        path: '/dashboard#team',
        open: 'Open your dashboard',
        before: [
            'Your GM tools show up once your league’s draft is final, and stay until the season ends.',
            'Sign in with the email address you used to register. If you still don’t see “Team Management”, ask your commissioner.',
        ],
        steps: [
            { name: 'Find your tools', text: ['You land on your dashboard when you sign in. “Team Management” and “Goalie Stats” are just for GMs.', 'If you play in more than one league, pick the one where you’re a GM.'] },
            { name: 'Name your team', text: ['Press “Rename”, type the new name, and save. It can be up to 32 characters, and two teams in your league can’t share a name.'] },
            { name: 'Set jersey numbers', text: ['Click a player’s number box and type a number from 1 to 99.'] },
            { name: 'Rate your players', text: ['Use the plus and minus buttons to rate each player. 10 is the best.', 'Keep ratings fair. A 9 or 10 limits that player to two goals a game, and the next draft starts from these ratings.'] },
            { name: 'Save your changes', text: ['Numbers and ratings aren’t saved until you press “Save Changes”.'] },
            { name: 'Email your team', text: ['Press “Copy Emails”, then paste them into a new email. You get everyone on your roster except yourself.'] },
            { name: 'Sort your stats', text: ['Click a heading to sort your team by it. Click it again to flip the order.', 'Goals, assists and penalty minutes come from the scoresheets, so you can’t change them here.'] },
            { name: 'Look at the goalies', text: ['“Goalie Stats” has every goalie’s goals-against average, rating and recent results. Click a goalie to see more.', 'Only the Goalie Coordinator can change a goalie’s rating.'] },
            { name: 'Preview a game', text: ['Under “Your Next Game”, press “View Preview” to see both teams’ rosters, and their goalies once they’re set.', 'If your league has attendance turned on, your next game is at the very top instead. Press “Preview” there.', '“2GL” marks a player with a two-goal limit.'] },
        ],
    },
    {
        id: 'attendance',
        audience: 'gm',
        title: 'See who’s playing',
        summary: 'See who’s going to each game, answer for a player, and hear about late dropouts.',
        path: '/dashboard#game-day',
        open: 'Open your dashboard',
        before: [
            'This is for leagues that have attendance turned on. If yours does, “Game Day” is on your dashboard.',
            'The emails have their own switch. If your league has them off, nobody gets a reminder, and you don’t hear about late dropouts.',
        ],
        steps: [
            { name: 'Give your answer', text: ['Your next game is at the top of your dashboard. Press “Going” or “Out”. It saves right away, and you can switch until the game starts.', 'Your players have the same buttons on their own dashboards.'] },
            { name: 'Email reminders', text: ['Anyone who hasn’t answered gets an email the day before the game, after 10 AM. It opens a page where they press “Going” or “Out”, without signing in.', 'They get one email per game, and they can turn the reminders off.'] },
            { name: 'See who’s playing', text: ['Press “Game Day” on your dashboard. Your players are in groups: “No reply”, “Out” and “Going”.', 'Goalies aren’t listed, because the Goalie Coordinator takes care of them.'] },
            { name: 'Check your numbers', text: ['The big number is how many of your skaters are going. Beside it is how many more you need to reach seven. By the league rules, a team with fewer than seven can still play, or choose to forfeit.', 'You also see the other team’s number, but no names. They see the same for your team.'] },
            { name: 'Answer for a player', text: ['If a player texts you, press their name, then “Going” or “Out”. It shows “by GM”, so you know it came from you.', 'The latest answer counts, so they can still change it themselves.', 'If it says “No email on file” or “Reminders turned off” under a name, they won’t get the email. Ask them yourself.'] },
            { name: 'Check suspensions', text: ['Suspended players are in their own group, with the reason and how long they’re out. They can’t be marked “Going”.'] },
            { name: 'Look ahead', text: ['Press another date to see who’s said what about a later game. Players can answer for those under “My Schedule”.', 'If a game moves to a different night, everyone is asked again. If only the time changes, the answers stay.'] },
            { name: 'Catch late changes', text: ['If someone says “Out” in the last three hours before a game, you get an email. Reply to it to reach that player.', 'If they change back to “Going”, you get another one. For changes before that, check Game Day.'] },
        ],
    },
    {
        id: 'goalie-coordinator',
        audience: 'coordinator',
        title: 'Schedule your goalies',
        summary: 'Let the site pick the week’s goalies, email them, and put them on the schedule.',
        path: '/coordinator',
        open: 'Open the Coordinator Console',
        roles: ['GOALIE_COORDINATOR'],
        before: [
            'This is for goalie coordinators. A site admin gives you that role.',
            'If you’re in more than one league, pick the one you coordinate first. “Coordinator” only shows up there.',
        ],
        steps: [
            { name: 'Open the console', text: ['Press “Coordinator”, next to your name. It opens on the next week of games. Press another week to plan ahead.', '“Available Goalie Pool” shows who’s out that week. Goalies mark that themselves, for each game night.'] },
            { name: 'Pick the goalies', text: ['Press “Generate Proposed Assignments”. The site keeps games even, shares out the late ones, and skips anyone who’s out.', 'These are only drafts. Nobody gets an email yet.'] },
            { name: 'Make changes', text: ['Press “Assign” for an open spot, or “Swap” to put someone else in. “Add a Substitute” shows the goalies who only fill in.', 'The team with the outline gets to choose its goalie. “Swap Goalies” trades the two goalies in a game.'] },
            { name: 'Email the goalies', text: ['Press “Send Confirmation Emails”. Each goalie gets a link to say yes or no, which works for seven days.', 'If someone’s link ran out or got lost, press “Re-send”.'] },
            { name: 'Check the replies', text: ['A number on your tab means someone needs you. Green is a yes, and red is a no.', 'If someone says no, press “Reassign” and pick another goalie. Then press “Send Confirmation”, so they get an email too. The one who said no is marked as out for that night.'] },
            { name: 'Publish the week', text: ['Press the green “Publish” button, check who gets the final email, and press “Send”. Only goalies who said yes are published.', 'If one drops out later, fill the spot and publish again. Only the new goalie gets an email.'] },
            { name: 'Rate your goalies', text: ['Press “Goalie Management”, then a goalie, and use the plus and minus. It saves right away.', 'GMs can see the ratings. The site uses them to keep games even.'] },
            { name: 'Choose your emails', text: ['Press “Notifications” to choose which emails you get, and where they go. You always get one when a goalie who said yes drops out.'] },
        ],
    },
    {
        id: 'ref-coordinator',
        audience: 'coordinator',
        title: 'Schedule referees and scorekeepers',
        summary: 'Confirm the people who signed up, fill the open spots, and put them on the schedule.',
        path: '/coordinator',
        open: 'Open the Coordinator Console',
        roles: ['REF_COORDINATOR', 'SCOREKEEPER_COORDINATOR'],
        before: [
            'This is for referee and scorekeeper coordinators. A site admin gives you that role.',
            'If you’re in more than one league, pick the one you coordinate first. “Coordinator” only shows up there.',
            'B League has no referee tab.',
        ],
        steps: [
            { name: 'Open the console', text: ['Press “Coordinator”, next to your name. You get a tab for each job you have, and a number means someone needs you.', 'Then press the week you want to work on.'] },
            { name: 'Confirm sign-ups', text: ['Referees and scorekeepers can sign up for games themselves. Press “Confirm” to give someone the game. They get an email that says so.'] },
            { name: 'Fill open spots', text: ['Press “Assign” and pick a name. They get an email right away, with a link to say yes or no. It works for seven days.', 'The list shows who’s playing in that game. Anyone who marked that day as away is grayed out.', 'Press “By Rink” to see each rink’s games together, so you can keep someone at the same rink.'] },
            { name: 'Check the replies', text: ['If someone says no, press “Reassign” and pick another person. If someone hasn’t answered, press “Re-send”.'] },
            { name: 'Publish the week', text: ['Press the green “Publish” button, check who gets the final email, and press “Send”. Only people who are confirmed are published.'] },
            { name: 'Make a change', text: ['If someone can’t make it, press “Remove”, then “Remove & Send Cancellation”. They get an email, and their name comes off the site.', 'Fill the spot, and publish again once the new person says yes.', '“Unpublish” takes a whole game’s names off the site. It doesn’t email anyone.'] },
            { name: 'Scorekeepers', text: ['The Scorekeeper tab works the same way, with one spot in each game.'] },
            { name: 'Choose your emails', text: ['Press “Notifications” to choose which emails you get, and where they go. You always get one when someone who said yes drops out.'] },
        ],
    },
    {
        id: 'users-and-roles',
        audience: 'admin',
        title: 'Manage people and roles',
        summary: 'Add people, choose what they can do, reset passwords, and turn off old accounts.',
        tool: 'users',
        path: '/admin?tab=users',
        open: 'Open Users & Roles',
        before: [
            'Only site admins can open Users & Roles. Commissioners can’t.',
            'One account works in every league and every season, so nobody needs a second one.',
        ],
        steps: [
            { name: 'Find someone', text: ['Type part of their name, username or email in the search box, then press “Edit”.', 'To list everyone with a job, like Scorekeeper or Commissioner, pick it under “Role”. The “Roles” column shows which leagues they have it in.'] },
            { name: 'Add a person', text: ['Search first, so nobody ends up with two accounts. If they aren’t there, press “Add User”. Their email makes a good username.', 'Give them a first password, press “Create User”, and send it to them yourself. The site doesn’t email it. They’ll choose their own the first time they sign in.', 'If a lot of new players need accounts, use “Generate Users” at the top. It makes them for everyone in a current or coming season who doesn’t have one. They set their own password with “Forgot Password?” where they sign in.', 'If “Same Person?” at the top shows a number, someone may be here twice under two emails. Open it and answer, so their seasons and stats stay together. Joining two people can’t be undone.'] },
            { name: 'Give a league role', text: ['Press “Edit”, find their league, and check each role they have: scorekeeper, referee, goalie, or one of the coordinators. Then press “Save Changes”.', 'League roles stay from season to season until you uncheck them.'] },
            { name: 'Make a commissioner', text: ['Check “League admin (commissioner)” in the league they’ll run. They can only run that league.', '“Admin” under “Account roles” is different. It opens every league and every tool, so only a few people should have it.'] },
            { name: 'Players and GMs', text: ['You don’t need to set these. People become players and GMs when a draft is finalized, and GM tools go away when the season ends.'] },
            { name: 'Reset a password', text: ['People can do this themselves with “Forgot Password?” where they sign in. If that doesn’t work, press “Edit”, then “Reset Password”, and type a new one.', 'Save it, and send it to them. They’ll be asked to choose their own the next time they sign in.'] },
            { name: 'Turn off an account', text: ['Press “Deactivate”, then “OK”. They can’t sign in anymore, but their games and stats stay on the site.', 'To bring them back, set “Status” to “Inactive”, find them, and press “Reactivate”. Their password and roles are the same as before.'] },
        ],
    },
    {
        id: 'staff-pay',
        audience: 'admin',
        title: 'Get your staff paid',
        summary: 'Add up what each referee and scorekeeper earned, have them check it, and send the sheet to the rink.',
        tool: 'staffpay',
        path: '/admin?tab=staffpay',
        open: 'Open Staff Pay',
        before: [
            'Only site admins can open Staff Pay. Commissioners can’t.',
            'Wait until the season’s last game has been played. The page tells you if any are left. A game counts once its start time has passed, unless it was cancelled or postponed.',
            'Do this once for each league. B League referees aren’t counted here, only its scorekeepers.',
        ],
        steps: [
            { name: 'Pick the season', text: ['At the top of the page, pick the league and the session that just ended.'] },
            { name: 'Set the rates', text: ['Press the amount for each person, or type another one. Anyone in red worked games but has no rate, and you can’t go on until they do.', 'If someone doesn’t want to be paid, type 0. They won’t get an email.'] },
            { name: 'Finalize the totals', text: ['The games come from the names on “Assignments”. “Solo” means a referee worked a game alone, so it counts as two.', 'If it looks right, press “Finalize assignments”.'] },
            { name: 'Email everyone', text: ['Press “Send confirmation requests”. Each person gets an email with their games and their total. They can say it’s right, or that something’s off.', 'The links work for 7 days. To send someone a new one, press “Resend” next to their name.'] },
            { name: 'Fix a mistake', text: ['If someone says something’s off, their note shows in red. Whoever finalized the totals gets an email about it too. Click a name to see the games they’re being paid for.', 'Fix the game on “Assignments”, or the rate at the top. Then come back and press “Re-finalize”. Only the totals that changed need a new answer. Press “Send” next to each of those.'] },
            { name: 'Finish the list', text: ['If someone never answers, check with them another way. Then press “Mark confirmed” next to their name.'] },
            { name: 'Send it to the rink', text: ['Once everyone is confirmed, type the email of the person who pays at the rink. Press “Download .xlsx” if you want to look the sheet over first.', 'Press “Email report to rink”. Their reply comes to you.', 'If you find a mistake later, fix it and email the report again. Changing someone’s rate in a newer season doesn’t change this one.'] },
        ],
    },
    {
        id: 'news-and-highlights',
        audience: 'admin',
        title: 'Post news and highlights',
        summary: 'Put an announcement or the video of the week on the home page, and take it down again.',
        tool: 'announcements',
        path: '/admin?tab=announcements',
        open: 'Open Announcements',
        before: [
            'Only site admins can post these. Commissioners can’t.',
            'For a highlight, download the clip from Live Barn first. It has to be an .mp4 file, up to 100 MB.',
        ],
        steps: [
            { name: 'Write your news', text: ['On “Announcements”, press “New Announcement”. Choose who sees it: every league, or just one.', 'Add a title and your message. To add a link, select the words, press the chain button, and paste the address.'] },
            { name: 'Choose the dates', text: ['It starts today and comes down by itself after two weeks. Change the dates if you want. With no end date, it stays up until you take it down.'] },
            { name: 'Post it', text: ['Press “Save Announcement”. It shows on the home page under “OBHL News” right away, or on the start date you picked. Nobody gets an email about it.'] },
            { name: 'Edit or remove it', text: ['Press “Edit” to fix something. To take it down, press its status. Press it again to put it back up.', 'When its end date has passed, it says “Ended”. Press that to choose new dates. “Delete” removes it for good.'] },
            { name: 'Add a clip', text: ['Go to “Highlights”, press “New Highlight”, and choose the clip.'] },
            { name: 'Pick the picture', text: ['Move the slider to the picture people should see before they press play. You can upload your own picture instead.', 'Give it a title. The description, week and YouTube link are optional.'] },
            { name: 'Post the highlight', text: ['Press “Upload Highlight”, and keep the page open until it’s done. It goes on the home page right away. Every league sees the same one.'] },
            { name: 'Swap it or hide it', text: ['Only the newest one shows, so next week just add another.', 'To hide one, press its status. The one before it comes back. “Edit” changes the words but not the video. For a different video, add a new highlight.'] },
        ],
    },
];

/**
 * Admins see every topic. Commissioners see all but the ones about tools only admins can open, so they can send the
 * others out. It doesn't matter which season is picked at the top.
 */
export function howToTopicsFor(user) {
    if (user?.roles?.includes('ADMIN')) return HOW_TO_TOPICS;
    const commissioner = user?.roles?.includes('LEAGUE_ADMIN') || user?.commissions?.length > 0;
    return commissioner ? HOW_TO_TOPICS.filter(t => t.audience !== 'admin') : [];
}

/** Opens at /how-to/<id> without signing in. */
export const isPublicHowTo = (topic) => !topic.tool;

/** Whether the button on a public how-to leads somewhere for this person. */
export function canUseHowTo(user, topic) {
    if (topic.audience === 'everyone') return !user;   // choosing a first password is for people who aren't in yet
    if (!user) return false;
    return !topic.roles || [...topic.roles, 'LEAGUE_ADMIN', 'ADMIN'].some(role => user.roles?.includes(role));
}

export function howToPath(id) {
    const topic = HOW_TO_TOPICS.find(t => t.id === id);
    return topic && isPublicHowTo(topic) ? `/how-to/${id}` : `/admin?tab=how-to&topic=${id}`;
}

/** 88 -> "1:28" */
export const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
