# Urgent reports and child safety: what to do

This is Glysmork's written process for the most serious reports. It covers:

- intimate images or nudity shared without consent (including morphed or AI "deepfake" images)
- blackmail or threats to share a recording (sextortion)
- anyone who may be under 18, and any child sexual abuse material (CSAM)

The law gives us **2 hours** to remove intimate images after a complaint (IT Rules, as amended in 2026). Child sexual abuse material must also be reported (POCSO Act).

## What the app does by itself, straight away

When a member reports someone with a reason about nudity, intimate images, blackmail or someone under 18, the app does this at once, even at night:

1. **Marks the report as urgent.** In the admin, urgent reports are listed first.
2. **Hides the reported person's photos** from everyone else.
3. **Takes them out of all matching** (Roulette, Smart Search, offline search).
4. **Saves a copy of the chat** between the two people with the report ("evidence"), so it is kept even if they delete their messages.
5. **Emails the moderation inbox** (`MODERATION_ALERT_EMAIL`, default glysmork@gmail.com), if email sending is set up on the server. It always writes a line starting `URGENT REPORT` to the server log.

So the 2-hour removal is met automatically. A person still has to review it.

## What a person must do

### Within 2 hours

1. Open **https://api.glysmork.com/admin/users/report/?is_urgent__exact=1**.
2. Read the reason and the **Evidence** field.
3. Decide:
   - **The report is true:** select the report, then choose **"Ban the reported users"**.
   - **The report is false or a mistake:** choose **"Urgent report was wrong: show their photos again and allow matching"**.
   - **Not sure yet:** leave it. The person stays hidden and out of matching until you decide.

### If it involves a child (anyone who may be under 18)

1. **Do not download, copy, screenshot or forward the material**, not even to report it. Having or sharing it is a crime.
2. **Ban the account.**
3. **Keep the evidence where it is.** Don't delete the report, the account or the messages. The report's Evidence field and the database backups keep it.
4. **Report it within 24 hours:**
   - online at **https://cybercrime.gov.in**, under "Report Women/Child Related Crime", and
   - to the local police.
   Give the reported username, the report number, and the date and time. Do not attach the material itself.
5. Write down the date and time you reported it, and any complaint number, in the report's reason field.

### If it is blackmail (sextortion)

1. **Ban the account.**
2. Tell the person who reported it: don't pay, keep screenshots, and call **1930** or report at **https://cybercrime.gov.in**.

## Orders from a court or the government

Lawful takedown orders must be acted on within **3 hours**. Remove the content or ban the account, reply to the sender, and keep a copy of the order.

## Keeping records

- Keep urgent reports and their evidence for **at least 1 year**. Never delete them while a police case is open.
- Database backups (kept 30 days) are an extra copy.

## Who is responsible

Grievance Officer: _[add name]_. Email: glysmork@gmail.com.
Check the urgent-reports list at least **twice a day**, and whenever an alert email arrives.

## Setting up the alert email (one time)

The alert email only works once the server can send email:

1. Create a Gmail "App password" for glysmork@gmail.com (Google Account → Security → App passwords).
2. Add `EMAIL_HOST_PASSWORD=<that app password>` to the server's `.env`.
3. Restart: `sudo systemctl restart glysmork-api`.

Until then, alerts are written only to the server log.
