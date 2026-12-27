// Plays the shopper, so `npm run test:payment` can finish a payment without a browser.
// It opens the payment page and presses Pay. Change it when you change the page.

const url = process.env.VORJO_PAY_URL;
if (!url) {
    console.error("Run this with: npm run test:payment");
    process.exit(1);
}

// Open the page, like a browser would.
const page = await fetch(url);
if (!page.ok) {
    console.error(`The payment page answered ${page.status}: ${await page.text()}`);
    process.exit(1);
}

// Press Pay. The test does this a second time for a paid session, which must not charge again.
const answer = await fetch(new URL("/pay", url), {
    method: "POST",
    body: new URLSearchParams({
        session: new URL(url).searchParams.get("session"),
        action: "pay",
    }),
});
if (!answer.ok) {
    console.error(`Paying answered ${answer.status}: ${await answer.text()}`);
    process.exit(1);
}
