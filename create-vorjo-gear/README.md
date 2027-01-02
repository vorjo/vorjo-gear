# create-vorjo-gear

Starts a new Gear for Vorjo sites. A Gear is your own server that a Vorjo site installs.

```sh
npm create vorjo-gear@latest my-gear
cd my-gear
npm install
npm run dev
```

It asks for a name, a type and a starter. For scripts and AI coding tools, pass them as flags:

```sh
npm create vorjo-gear@latest my-gear -- --name "My Gear" --type private --starter minimal --yes
```

The starters are `minimal`, `widget`, `stock-sync`, `admin-page` and `payment`. `npm run dev` runs your Gear against a local
test store, with no Vorjo account.

Guide: https://vorjo.com/developers/build-your-first-gear · SDK: [`@vorjo/gear-sdk`](https://www.npmjs.com/package/@vorjo/gear-sdk)
