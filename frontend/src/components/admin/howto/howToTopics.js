/**
 * What the How To page teaches. Each topic is a video plus the same steps in writing.
 *
 * The video, its cover and the time each step starts live in src/assets/how-to under the topic's id, written
 * there by scripts/how-to-videos/build.cjs. Step names must match the video's (tests/howTo.test.js checks).
 * `tool` is the admin tool the topic is about, by the same name canOpenAdminTool uses.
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
            { name: 'GMs rate', text: ['Each GM types their name, then taps a number from 1 to 10 for each player. 10 is the best.', 'Ratings save by themselves, and other GMs can’t see them. When they’re done, they press “Finalize my ratings”.'] },
            { name: 'Check progress', text: ['Your page shows how many players each GM has rated, and who has finalized.', 'If a GM needs to change something, press “Reopen” next to their name. If they lost their page, press “Copy their link” and send it to them.'] },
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
        id: 'schedule',
        audience: 'commissioner',
        title: 'Make your schedule',
        summary: 'Turn the rink’s ice times into a full season, with playoff weeks set aside.',
        tool: '/admin/schedule',
        path: '/admin/schedule',
        open: 'Open Schedule',
        before: [
            'Finish your draft first, so your teams are in place. You need an even number of teams.',
            'Put the rink’s ice times in a CSV file with four columns: Week, Date, Rink and Time. The rink is Tubbs or Cardinal.',
        ],
        steps: [
            { name: 'Pick your season', text: ['Check that your own league’s season is picked. If it isn’t, choose it from the list.'] },
            { name: 'Add the ice times', text: ['Drop your file in the box. If you’re not sure how to set it up, download the template and fill it in.', 'The last three weeks are kept for playoffs.'] },
            { name: 'Generate', text: ['Press “Generate Schedule”. The site sets every matchup, and shares out the early and late games.'] },
            { name: 'Check it', text: ['Nothing is saved yet. You can change a time, a rink or a team right in the list.', 'Playoff games say TBD for now. After the regular season, come back and press “Initialize Playoff Bracket” to fill them in.'] },
            { name: 'Save it', text: ['Press “Save Schedule”, confirm, and wait until it says “Saved”. Your games are on the public Schedule page right away.', 'Once it’s saved you can’t generate it again. You can still change single games or add weeks, then press “Save Changes”.'] },
        ],
    },
];

/** Admins see every topic. Commissioners see theirs whichever season is picked at the top, even before they have one. */
export function howToTopicsFor(user) {
    if (user?.roles?.includes('ADMIN')) return HOW_TO_TOPICS;
    const commissioner = user?.roles?.includes('LEAGUE_ADMIN') || user?.commissions?.length > 0;
    return commissioner ? HOW_TO_TOPICS.filter(t => t.audience === 'commissioner') : [];
}

export const howToPath = (id) => `/admin?tab=how-to&topic=${id}`;

/** 88 -> "1:28" */
export const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
