# Crew mailbox: set-up

The crew mailbox is a small program on **your own free Cloudflare account**. Phones and office computers use it to pass
changes to each other (Field Tools > **Crew Sync**). Everything is locked on the phone or computer before it is sent, so the
mailbox only holds scrambled records it can't read. There is no project data and no key in this folder.

> Before real project data goes through it: Nevada's cloud standard (S.5.06.01) asks the agency's security officer to review a
> cloud service first. Until then, try it with a made-up project in Beta. The facts they will ask for are at the end.

## Set it up (once, about 15 minutes, on the office computer)

1. Make a free account at [dash.cloudflare.com](https://dash.cloudflare.com/sign-up). Turn on two-step sign-in in its profile.
2. Click [**Deploy to Cloudflare**](https://deploy.workers.cloudflare.com/?url=https://github.com/baileybrown2302-creator/SurveyTools/tree/main/crew-mailbox).
   Sign in to GitHub when it asks (it puts a copy of this folder in your GitHub), keep the suggested names, and click deploy.
3. When it finishes, open the address it shows (`https://field-tools-crew-mailbox.<your name>.workers.dev`). It should say
   "Field Tools crew mailbox is running". Copy that address.
4. In Field Tools on the office computer: **Crew Sync** > **Set up a new crew mailbox**. Type a crew name and your name, paste
   the address, and click **Create crew**. Do this right away: the first device to do it becomes the office.
5. Click **Save office key** and keep the file private. It is the only way back in as the office if the computer is replaced.
6. Tick the projects to share.

With a command line instead of steps 2 and 3: `npm install && npx wrangler deploy` in this folder.

## Add the crew

On the office computer: Crew Sync > Add a phone or computer > **Crew phone**. On each phone, open Field Tools **from its home
screen icon** (on an iPhone, Safari keeps separate data), go to Crew Sync, type a name and scan. The code works for everyone
for 24 hours.

## Who can change what

| | Crew phone | Office |
|---|---|---|
| Project info, coordinates, alignments, AEB, plan imports | Read; can add new points | Change |
| Control point elevation, observations and status | Change | Change |
| Tests, level loops, slope staking, photos | Change its own | Change |
| Schedule and structure marks, stakeout lists, materials | Change | Change |

The mailbox refuses anything else, and the phone puts the original back. Replaced and deleted versions are kept 90 days.

## Limits

- Free plan: 100,000 requests a day and 5 GB in total; this mailbox stops at 900 MB. Unticking a finished project frees its space.
- Phones sync while the app is open and has signal. An iPhone doesn't let a web app sync while it is closed.
- Names are typed in by each person. They are not a login.
- Cutting a phone off stops it from reading and sending. It doesn't erase what is already on it.

## For a security review

- Where: one Cloudflare Worker and one Durable Object (SQLite). The code asks for western North America, which Cloudflare treats as
  a preference, not a guarantee.
- In transit: HTTPS. At rest: every record is encrypted on the device with AES-256-GCM before upload; record names are HMAC-SHA-256
  hashes. The key is made on the office computer and passed on only inside the join code. Cloudflare can see sizes, times and which
  device saved a record, not contents.
- Access: a random token per device, stored as a hash; office and crew roles checked by the server; invites run out after 24 hours
  (except the office key); single devices can be cut off. There is no multi-factor sign-in for crew devices.
- Code: `worker.js` in this folder and `lib/sync.js`.
