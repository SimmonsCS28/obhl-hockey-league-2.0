# Getting OBHL into the app stores

One app in `mobile/` makes both versions. The `store` build profile is described in [mobile/README.md](../mobile/README.md#build-for-the-app-stores). Store rules were checked on December 27, 2026.

## 1. Decide who owns the accounts

Each store needs its own developer account. The owner's name shows publicly as the seller or developer.

| | Organization | Personal |
| --- | --- | --- |
| Name shown | The organization | A person's legal name |
| Needs | A registered legal entity with a D-U-N-S number (free) | One person's ID |
| Google Play testing before launch | Appears exempt, confirm in Play Console | 12 testers opted in for 14 days in a row |

Google Play costs $25 once. Apple costs $99 a year, and registered nonprofits can ask Apple to waive it. Apple does not accept a trade name as an organization.

- [x] Owner chosen: personal accounts first. The app can move to an organization later
- [ ] Google Play account open and verified
- [ ] Apple Developer account open and verified

## 2. Finish the app and website

- [ ] The phone app pull request (98) is merged
- [ ] The league approves the [privacy policy](../frontend/src/components/public/PrivacyPage.jsx), including the 30-day deletion promise
- [ ] `CONTACT_EMAIL` is filled in on that page
- [ ] The page is live at https://oldbuzzardhockey.com/privacy
- [ ] A fictional reviewer account exists on the live site, with a team and a schedule to look at. Store reviewers sign in with it. Enter its password only in the store consoles
- [ ] TalkBack and VoiceOver checked on real phones

Members cannot create an account in the app, so the stores' in-app account deletion rules should not apply. Keep sign-up links out of the app, because Google counts those too. The admin tools button opens the website for admins only.

## 3. Prepare the listings

- [ ] Short and full descriptions, category Sports, support web address
- [ ] Screenshots from the fictional demo, never real members
- [ ] Google feature graphic, 1024 × 500
- [ ] Age rating questions in both stores

Privacy answers for both forms. The app collects a name, email address and user ID to run the account, linked to the person. Nothing is used for tracking or advertising. Data is encrypted in transit, and people can ask for deletion.

## 4. Test, then release

- [ ] Android: build, upload the first bundle by hand in Play Console, then run internal testing
- [ ] Android, personal account only: closed test with 12 testers for 14 days, then apply for production access
- [ ] iPhone: build, then test through TestFlight
- [ ] Submit both for review
- [ ] Ask beta testers to delete OBHL Beta after installing the store app

From April 2027 Apple requires apps to be built with the iOS 27 tools. Check the Expo build image before submitting after that.
