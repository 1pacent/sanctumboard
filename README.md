# sanctumboard.com

The public shopfront for **SanctumBoard — governance, with proof**.

Static HTML + CSS (no build step). Deploys anywhere that serves files:
- **Vercel**: import this repo, framework "Other", no build command, output directory `.` — then add the domains `sanctumboard.com` and `www.sanctumboard.com`.
- Docker/nginx (legacy): `docker compose up`.

## Working on it

- Each page is its own HTML file. The header and footer are repeated in each, so change them everywhere.
- `pricing.js` fills in prices, plan features and every mention of the trial from
  `demo.sanctumboard.com/api/plans`. Never write a price or a trial promise into the HTML:
  mark trial text `data-trial-only hidden` and it appears only while trials are open.
- Trial buttons ask for the Professional plan, because that is where every feature shown here is included.
- That feed only answers `sanctumboard.com`, so previews show "See current pricing" and "Get started".
- `data-when="feature_key"` (written with `hidden`) shows text once a plan in the feed lists that feature. Own
  agents use `own_agents`: whoever releases them only has to put that key on the Professional plan.
- `img/` holds real product screens with example data. Replace them when the product changes.
- `professional.html` explains what the Professional plan adds. When a feature joins or leaves that plan, change it there too.
- Adding a page? Add it to `sitemap.xml` and the footers.
- No email address goes on any page. Link to `/contact`, or `/contact?about=security` to choose the topic
  (`help`, `plans`, `billing`, `privacy`, `security`, `other`).

## The contact form

`contact.html` and `contact.js` are the page. `api/contact.mjs` runs on Vercel in Sydney, checks the "I'm not a
robot" puzzle and saves the message in a private AWS store. SB HQ (`1pacent/sb-hq`) collects it from there.
Nothing about support runs in the product.

It needs three settings in Vercel, Production: `CONTACT_FORM_SECRET`, `CONTACT_BUCKET` and `AWS_ROLE_ARN`.
Until they are there it tells visitors it isn't working. `SETUP.md` in `sb-hq` has the steps.

Test it with `node --test tests/*.mjs`.

Related properties:
- Live product: https://demo.sanctumboard.com
- AI governance assessment: https://assess.sanctumboard.com (blocked in Vercel, and not linked from this site until it is ready to sell)
- Documentation: https://docs.sanctumboard.com

The commercial arm is kept separate from the community: nothing on this site
links to or mentions the community property.
