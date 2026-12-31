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
- `data-until="feature_key"` marks a "Coming soon" tag that disappears once a plan in the feed lists that
  feature. `SOON` in `pricing.js` does the same on the plan cards. Two keys use it: `paper_helpers` and
  `own_agents`. Whoever releases those features only has to put that key on the plan.
- `img/` holds real product screens with example data. Replace them when the product changes.
- Adding a page? Add it to `sitemap.xml` and the footers.

Related properties:
- Live product: https://demo.sanctumboard.com
- AI governance assessment: https://assess.sanctumboard.com
- Documentation: https://docs.sanctumboard.com

The commercial arm is kept separate from the community: nothing on this site
links to or mentions the community property.
