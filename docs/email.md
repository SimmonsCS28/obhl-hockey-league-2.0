# Email

The gateway sends every email, through [Resend](https://resend.com) or Amazon SES. Resend is used until SES is switched on.

## Switching

```sql
-- SES
INSERT INTO app_settings(setting_key,setting_value) VALUES ('mail_provider','ses')
ON CONFLICT (setting_key) DO UPDATE SET setting_value='ses',updated_at=now();
-- Back to Resend
UPDATE app_settings SET setting_value='resend',updated_at=now() WHERE setting_key='mail_provider';
```

It takes effect on the next email, with no restart. Keep `RESEND_API_KEY` set while Resend is the way back. Both send from `RESEND_FROM_EMAIL`.

SES only works on the AWS server, because the gateway signs in with that server's own role. A copy of the site or its database somewhere else can't send through SES.

## Setting up SES

Everything is in **us-east-1**, where the server is. Until the steps are done and a test email has arrived, leave the setting on Resend.

1. **Verify the domain.** SES > Identities > Create identity > Domain: `oldbuzzardhockey.com`, Easy DKIM (2048 bit), custom MAIL FROM domain `bounce.oldbuzzardhockey.com`. `send.` belongs to Resend.
2. **Add the DNS records it shows**: three `_domainkey` CNAMEs, and one MX and one TXT for `bounce`. Leave Resend's records in place.
3. **Bounces and complaints.** Create an SNS topic with an email subscription to an inbox someone reads, then choose it for bounces and complaints on the identity's Notifications tab. Without this they go to `noreply@`, which can't receive mail.
4. **Let the server send.** Add this to the server's role:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [{
       "Effect": "Allow",
       "Action": ["ses:SendEmail", "ses:SendRawEmail"],
       "Resource": "*",
       "Condition": {"StringEquals": {"ses:FromAddress": "noreply@oldbuzzardhockey.com"}}
     }]
   }
   ```

5. **Request production access** on the SES account dashboard. Before that, SES sends 200 emails a day, and only to verified addresses.

## What is different with SES

- **No dropped repeats.** Resend drops a second copy of an attendance email. SES doesn't, so there an email counts as sent before it goes out, and one whose answer got lost is not tried again. A refusal or an outage is still tried again later.
- **Suppressed addresses.** After a hard bounce or a complaint SES accepts email for that address and doesn't send it. If someone says they get nothing, look under SES > Suppression list.
- **No list of sent emails.** SES shows totals only.

## Stopping reminders

Attendance reminders have a link, and a header for the mail program's own Unsubscribe button. Either one puts the address in `attendance_reminders_off`, for every league and season. The same link turns them on again. Their GM sees "Reminders turned off" next to a player who hasn't answered.

## Testing

`scripts/local/check-attendance.py` runs the reminders against stand-ins for both services. `SES_STAND_IN` is the address of a made-up SES; never set it on the live site.
