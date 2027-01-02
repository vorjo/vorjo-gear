# Vorjo Gear SDK

Build **Gears** for Vorjo sites. A Gear is your own server that a Vorjo site installs. It hears about orders and stock
changes, reads and changes the site's data with an access token, and can add a widget to the site's pages or a page to the
owner's Admin Panel.

This package does the parts that are easy to get wrong:

- **Webhooks**: checks Vorjo's signature on the raw body, in constant time, with a 5-minute replay window; answers the review's
  `ping`; skips a delivery it already handled; refuses events meant for another Gear.
- **Installs**: keeps each site's access token when the Gear is installed and forgets it on uninstall. Each handler gets an
  API client for that site only.
- **API client**: every route a Gear's token may call, with paging, waits on `429 Retry-After`, retries only when it's safe,
  and an `Idempotency-Key` on every REST `POST`.
- **Manifest check**: Vorjo's own rules and messages (copied from the server, and tested against it).
- **Admin pages and widgets**: session tokens and signed links, the frame headers, and a small browser helper.
- **A local simulator**: `vorjo-gear dev` runs your Gear against a local test store with signed test events. No account needed.
- **Payments**: signed payment sessions, verify and refund calls, and a test that plays Vorjo's side of the whole payment flow.
- **Starters**: a minimal private Gear, a product page widget, a stock sync for a till (POS), an admin page,
  and a way to pay at checkout.

Node 20 or newer. No dependencies. Plain JavaScript with full TypeScript types.

## Start

```sh
npm create vorjo-gear@latest my-gear
cd my-gear
npm install
npm run dev
```

In a project you already have: `npm install @vorjo/gear-sdk`. For AI coding tools and scripts, pass everything as flags after
`--`: `--name`, `--type private|unlisted|public`, `--starter minimal|widget|stock-sync|admin-page|payment`, `--yes`.

Every version is also kept on vorjo.com, like https://vorjo.com/developers/sdk/vorjo-gear-sdk-0.2.0.tgz.

Before 0.2.0 the package was called `vorjo-gear`. Gears that import from `vorjo-gear` keep working. To move one over, install
`@vorjo/gear-sdk` and change the name in your imports; the functions and the `vorjo-gear` command are the same.

## A small Gear

```js
import http from "node:http";
import { createGear, FileTokenStore } from "@vorjo/gear-sdk";
import { nodeWebhook } from "@vorjo/gear-sdk/node";

const gear = createGear({
    // Your Gear's client ID, like "my-gear-k7q2m9xd".
    id: process.env.VORJO_GEAR_ID,

    // Its client secret (it starts with "vgs_").
    secret: process.env.VORJO_SIGNING_SECRET,

    // Where each site's token is kept. A file is fine for trying things out.
    // Use your own database in production.
    store: new FileTokenStore(),
});

// Vorjo calls this whenever an order is paid. Adding a note needs "write_orders" in the
// manifest's scopes.
gear.on("order.paid", async (event, { client }) => {
    const order = event.data;

    await client.orders.addNote(order.id, `Paid: ${order.total} ${order.currency}`);
});

// nodeWebhook() checks every signature for you before your handlers run.
const server = http.createServer(nodeWebhook(gear));

server.listen(3000);
```

Express: `app.post("/webhooks", expressWebhook(gear))` from `@vorjo/gear-sdk/express`, **before** `express.json()`.
Workers, Deno, Bun, Hono, Next.js: `fetchWebhook(gear)` from `@vorjo/gear-sdk/fetch` takes a `Request` and gives a `Response`.

## Your Gear's ID, secret and token

1. Open **Your Gears** (vorjo.com/app/developers) and press **Create Gear**. The ID (the client ID) is the name plus 8 random
   characters, like `my-gear-k7q2m9xd`, and never changes. Put the same ID in your manifest's `"id"`.
2. The client secret (`vgs_…`) is shown once. Press **Download .env** for a `<client ID>.env` file and save it as your
   server's `.env`:

    | Variable                                      | What it is                                                                                                                                    |
    | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
    | `VORJO_CLIENT_ID`, `VORJO_GEAR_ID`            | The Gear's client ID (the same value twice)                                                                                                   |
    | `VORJO_CLIENT_SECRET`, `VORJO_SIGNING_SECRET` | The client secret (the same value twice): it signs webhooks, links and admin page sessions, and proves your server in the OAuth code exchange |
    | `VORJO_API_BASE`                              | Vorjo's API address                                                                                                                           |

    Lost it? **Rotate** on the Gear's page: the old secret keeps working for 24 hours, and webhooks carry both signatures meanwhile (the SDK checks both).

3. **Install** on one of your sites. No token is shown at install. The access token reaches your Gear one of three ways:
    - **Install address** (`install.webhook`): Vorjo sends `app.installed` with the token; the SDK saves it. **Reconnect** in
      the Developer dashboard sends a new token, which replaces the old one.
    - **No install address, no OAuth** (private Gears): press **Show token** next to the site under **Installed on**, then
      `gear.addInstall({ token })`. **New token** makes another and stops the old one.
    - **OAuth** (`oauth.redirectUrls`): the install notice has no token (`data.oauth: true`). Send the owner to
      `authorizeUrl(...)`. When they come back, swap the code for a token on your server and save it:

        ```js
        const result = await exchangeCode({
            gearId,
            clientSecret: process.env.VORJO_CLIENT_SECRET,
            code,
            redirectUri,
            verifier,
        });

        await gear.store.set(result.site.id, installFromExchange(result));
        ```

## The commands

|                                      |                                                                                                                                                                                                                                                  |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `vorjo-gear create [folder]`         | Create a Gear from a starter (`create-vorjo-gear` does the same)                                                                                                                                                                                 |
| `vorjo-gear check [vorjo.gear.json]` | Check the manifest with Vorjo's own rules. `--submit` also lists what a review needs; `--json` for tools                                                                                                                                         |
| `vorjo-gear dev`                     | Start your server (`node server.js` or `npm start`) with a mock Vorjo API and send it signed events. `--send all --exit` runs everything once and exits (for tests and AI tools). `--send payment --pay-cmd "node pay.js"` runs the payment test |

## Good to know

- **Local addresses:** Vorjo sends webhooks only to public `https://` addresses; `localhost` and private networks are refused.
  Use `vorjo-gear dev` on your computer, then put the server online (or use a tunnel) to try it on a real site.
- **Raw body:** the signature covers the exact bytes. Give the SDK the raw body, never `JSON.parse`d data.
- **Tokens** are never logged or printed by the SDK. `FileTokenStore` is for trying things out: in production, keep tokens in your
  database (any object with `get`, `set`, `delete`, `findBySlug`, `list`).
- **Paid Gears:** Vorjo bills the site. An install that works is a paying (or trialing) site; `isPaying(install)` tells live
  installs from your own site (`dev`) and reviewers (`review`). There's no billing API.
- **Payment Gears** (checkout payment methods): start with `--starter payment` and `npm run test:payment`. You can make a private one for
  your own sites; public and unlisted ones are invite-only. The guide is at vorjo.com/developers/payment-gears.

Docs: [Build your first Gear](https://vorjo.com/developers/build-your-first-gear) ·
[SDK reference](https://vorjo.com/developers/gear-sdk) · [Build a Gear with AI](https://vorjo.com/developers/build-with-ai)

## This repository

`src/` the library (plain JavaScript), `types/` its TypeScript types, `bin/` the command line, `templates/` the starters,
`test/` the tests (`npm test`), `create-vorjo-gear/` the `npm create` package, `vorjo-gear/` the package under its earlier name. The files ending in `.generated.js` are made from
Vorjo's own server rules, so the manifest check and lists match the Developer dashboard exactly: please don't edit them
manually. Bugs, questions and ideas: https://github.com/vorjo/feedback. Security problems: see https://vorjo.com/developers/security instead.

MIT license: see [LICENSE](LICENSE).
