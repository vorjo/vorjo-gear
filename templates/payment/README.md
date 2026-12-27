# __GEAR_NAME__

A way to pay at checkout, for Vorjo sites, with a "4 payments" line under the price on product pages. The provider, Acme
Pay, is pretend: it never takes real money. Put yours in `provider.js`.

- `server.js`: the Gear. The payment page, the signed webhook to Vorjo, `/verify`, `/refund`, the widget and a **Check the
  keys** button on the settings form.
- `provider.js`: the pretend provider. Three small functions to replace.
- `ledger.js`: your own record of every payment, in a plain file. Use your database in production.
- `pay.js`: plays the shopper in the payment test.
- `vorjo.gear.json`: the manifest, with the `payment` part, settings in tabs and the widget.

## Try it here, no site needed

```sh
npm install
npm run test:payment
```

`npm run test:payment` plays Vorjo's side of the whole flow on your computer: signed payment sessions, your webhook, the
verify call, full and partial refunds, and the calls your server must refuse. It prints what passed and what didn't, with the
review's own checks at the end, and exits with 1 when something failed.

To pay on the page yourself, run `npm run dev`, press **m** and open the address it prints. `npm run check` checks
`vorjo.gear.json` with Vorjo's own rules.

## Before real payments

- Replace the three functions in `provider.js`. Until then the starter refuses anything that isn't a test payment.
- Keep payments in your database, and send webhooks from a queue that keeps trying.
- Change `label`, `hint`, `methods` and `currencies` in `vorjo.gear.json` to what your provider takes.
- The **Mode** setting starts on Test: `testWhen` in `vorjo.gear.json` tells Vorjo that only the site's preview may offer the
  Gear then. On Real payments, checkout offers it once the merchant ID and secret key are filled in.
- Want your logo beside the label at checkout? Add `payment.logo`, the address of a PNG, JPG or WebP picture, or a list of up to 6. Optional.
- Read the rules: https://vorjo.com/developers/payment-gears

## Put it on your site

1. **Put the server online.** Vorjo only sends to public `https://` addresses (never `localhost`). Any host that runs Node 20 works.
   For a quick test from your own computer, a tunnel gives you a public https address for it.
2. In `vorjo.gear.json`, change `https://gear.example.com` to your server's address.
3. In Vorjo, open **Your Gears** (vorjo.com/app/developers) and press **Create Gear**. Vorjo gives it an ID: its name plus 8
   random characters, like `my-gear-k7q2m9xd`. It never changes.
4. Press **Download .env** and save the file as `.env` next to `server.js`. It holds the client ID and secret, also under the
   names the SDK reads (`VORJO_GEAR_ID`, `VORJO_SIGNING_SECRET`). The secret is shown once; lost it? **Rotate** it.
5. In `vorjo.gear.json`, set `"id"` to that ID, run `npm run check`, and paste the manifest into the Gear's page.
6. Press **Install** and pick your site; its Admin Panel opens on the Gear: press **Install** there. No token is shown at install.
   Vorjo sends `app.installed` with the site's access token to your install address (once), and the SDK keeps it. No install
   address? Press **Show token** next to your site under **Installed on** and put it in `VORJO_TOKEN`. A Gear with OAuth
   (redirect URLs) gets its token with `exchangeCode` instead: its install notice has no token.
7. Make test payments from your site's **preview**: its orders are tests. Shoppers see your method once you switch **Mode** to
   Real payments and add the keys. From then on the live site takes real orders.

**Before real use:** `FileTokenStore` keeps tokens in a plain file. Use your database instead (any object with `get`, `set`,
`delete`, `findBySlug` and `list`). Never commit `.env`, `.vorjo-tokens.json` or
`.payments.json`.

Docs: https://vorjo.com/developers/payment-gears · SDK reference: https://vorjo.com/developers/gear-sdk
