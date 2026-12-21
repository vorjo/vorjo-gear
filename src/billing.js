// Paid Gears: Vorjo bills the shop owner, so your Gear never touches card details.
//
// Here's what your server can know:
//   - A working token means the Gear is installed, so the subscription (or its free trial) is
//     running. When it ends, Vorjo uninstalls the Gear: you get app.uninstalled and the token
//     stops working.
//   - install.mode tells you why the Gear is there. You get it with the app.installed event, or
//     from client.shop() as gear.mode. It's "live" (a shop that pays, or is in its trial), "dev"
//     (your own site, free) or "review" (a Vorjo reviewer, free).
//
// There's no billing API for Gears. Trial dates and prices stay between the owner and Vorjo.

/** Is this install a paying (or trialling) shop, rather than your own site or a reviewer's? */
export const isPaying = (install) => (install?.mode || "live") === "live";
