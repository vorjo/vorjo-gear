# __GEAR_NAME__

A Gear (an add-on) for Vorjo shops. It keeps a till (POS) and the shop's stock in step: a sale at the till takes the shop's stock down (once, even if the till sends it twice), a paid shop order is passed to the till, and low stock is reported.

`server.js`: the Gear. `sale.js`: pretends to be the till (`npm run sale -- MUG-01` while `npm run dev` runs). `vorjo.gear.json`: its manifest.

## Try it here, no shop needed

```sh
npm install
npm run dev
```

`npm run dev` starts your server with a made-up signing secret and a pretend Vorjo API, then sends it what Vorjo would: the
review's `ping`, the install notice with an access token, and a sample of each event in the manifest (signed, like the real ones).
Press the keys it shows to send more. `npm run check` checks `vorjo.gear.json` with Vorjo's own rules.

While `npm run dev` runs, run `npm run sale -- MUG-01` in a second terminal: the pretend shop's stock goes down, and at 3 left it sends `inventory.low`.

## Put it on your shop

1. **Put the server online.** Vorjo only sends to public `https://` addresses (never `localhost`). Any host that runs Node 20 works.
   For a quick test from your own computer, a tunnel gives you a public https address for it.
2. In `vorjo.gear.json`, change `https://gear.example.com` to your server's address.
3. In Vorjo, open **Your Gears** (vorjo.com/app/developers) and press **Create Gear**. Vorjo gives it an ID: its name plus 8
   random characters, like `my-gear-k7q2m9xd`. It never changes.
4. Press **Download .env** and save the file as `.env` next to `server.js`. It holds the client ID and secret, also under the
   names the SDK reads (`VORJO_GEAR_ID`, `VORJO_SIGNING_SECRET`). The secret is shown once; lost it? **Rotate** it.
5. In `vorjo.gear.json`, set `"id"` to that ID, run `npm run check`, and paste the manifest into the Gear's page.
6. Press **Install** and pick your site; its Admin Panel opens on the Gear: press **Install** there. No token is shown at install.
   Vorjo sends `app.installed` with the shop's access token to your install address (once), and the SDK keeps it. No install
   address? Press **Show token** next to your site under **Installed on** and put it in `VORJO_TOKEN`. A Gear with OAuth
   (redirect URLs) gets its token with `exchangeCode` instead: its install notice has no token.

**Before real use:** `FileTokenStore` keeps tokens in a plain file. Use your database instead (any object with `get`, `set`,
`delete`, `findBySlug` and `list`). Never commit `.env` or `.vorjo-tokens.json`.

Docs: https://vorjo.com/developers/build-your-first-gear · SDK reference: https://vorjo.com/developers/gear-sdk
