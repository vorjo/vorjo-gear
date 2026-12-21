// Not shipped: compiled by `npm run types` to check the declarations hang together and read well from TypeScript.
import {
    createGear,
    MemoryTokenStore,
    defineGear,
    VorjoClient,
    type WebhookEvent,
} from "./index.js";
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
const m = defineGear({
    id: "my-gear",
    name: "My Gear",
    type: "private",
    scopes: ["read_orders", "inventory:write"],
    webhooks: [{ event: "order.paid", url: "https://gear.example.com/h" }],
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
