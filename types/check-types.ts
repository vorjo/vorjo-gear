// Not shipped: compiled by `npm run types` to check the declarations hang together and read well from TypeScript.
import {
    createGear,
    MemoryTokenStore,
    defineGear,
    VorjoClient,
    toMinorUnits,
    type WebhookEvent,
} from "./index.js";
import { runPaymentTest, type Simulator } from "./testing.js";
import { connectEditorBox } from "./browser.js";
const gear = createGear({
    id: "my-gear",
    secret: "vgs_x",
    store: new MemoryTokenStore(),
});
gear.on("order.paid", async (event, { client }) => {
    const total: number = event.data.total;
    await client?.orders.addNote(event.data.id, `Paid ${total}`);
});
gear.on("inventory.low", (event) => {
    const left: number = event.data.inventory;
    return left;
});
gear.onListAction("list", async ({ place, ids, client }) => {
    const r = await client?.rest.lists.set(
        place,
        ids.map((id) => ({ id, values: { state: "listed" } })),
    );
    return { done: r?.saved, failed: r?.failed, message: "Listed." };
});
const m = defineGear({
    id: "my-gear",
    name: "My Gear",
    type: "private",
    scopes: ["read_orders", "inventory:write"],
    webhooks: [{ event: "order.paid", url: "https://gear.example.com/h" }],
    lists: {
        order: {
            columns: [
                {
                    id: "state",
                    label: "Listing",
                    type: "choice",
                    options: [{ value: "listed", label: "Listed", color: "green" }],
                },
            ],
            actions: [
                {
                    id: "list",
                    label: "List selected",
                    confirm: "They go live.",
                    url: "https://gear.example.com/h",
                },
            ],
        },
    },
});
const c = new VorjoClient({
    token: "vgt_x",
});
async function f() {
    for await (const o of c.rest.orders.all({
        status: "open",
    }))
        o.lines.map((l) => l.sku);
    const e: WebhookEvent<"app.installed"> | null = null;
    return [m, e];
}
f();

// A Payment Gear, with settings in tabs and a button on them.
gear.settingsAction("checkKeys", async ({ client }) => ({
    message: (await client?.settings())?.apiKey ? "Works" : "Add your key",
}));
async function payment(token: string, body: string, headers: Record<string, string>) {
    const session = gear.paymentSession(token);
    const cents: number | null = toMinorUnits(session.amount, session.currency);
    const answer = await gear.sendPaymentEvent(session, {
        reference: "acme_1",
    });
    const refund = gear.paymentCall({
        body,
        headers,
    });
    return [cents, answer.result === "paid", refund.refund, refund.reason];
}
defineGear({
    id: "acme-pay",
    name: "Acme Pay",
    settings: {
        tabs: [
            {
                id: "account",
                label: "Account",
                sections: [
                    { title: "Keys", fields: [{ key: "apiKey", label: "Key", type: "secret" }] },
                ],
            },
        ],
    },
});
async function test(sim: Simulator) {
    const t = await runPaymentTest({
        payments: sim.payments!,
        pay: async ({ url }) => ({ ok: (await fetch(url)).ok }),
    });
    return t.review.every((r) => r.state === "pass");
}
export { payment, test };

// A box beside the product editor.
defineGear({
    id: "seo-helper",
    name: "SEO Helper",
    type: "private",
    scopes: ["read_products"],
    origins: ["https://gear.example.com"],
    editorBoxes: [
        { id: "seo", title: "SEO", url: "https://gear.example.com/box", place: "product" },
    ],
});
export async function box(token: string) {
    const { claims } = await gear.boxSession(token, { place: "product" });
    const panel = connectEditorBox();
    panel.onItem(({ item, can }) => [item.id, can.includes("seo.title")]);
    const { status } = await panel.suggest("seo.title", "Stoneware mug, 12 oz");
    return [claims.item, status === "applied"];
}
