// Sample data for the local simulator, shaped like the real thing. See
// https://vorjo.com/developers/webhook-events and https://vorjo.com/developers/rest-api
// Everything here is sample data: neutral names, example.com addresses and US dollars.
export const SHOP = {
    id: "dev_shop_1",
    slug: "demo-shop",
    name: "Demo Shop",
    url: "https://demo-shop.example.com",
    currency: "USD",
};

export const products = () => [
    {
        id: "903",
        handle: "stoneware-mug",
        title: "Stoneware Mug",
        description: "A heavy mug for slow mornings.",
        status: "active",
        type: "Kitchen",
        vendor: "Demo Shop",
        tags: ["mugs"],
        images: [],
        options: [],
        collectionIds: [],
        priceMin: 18,
        priceMax: 18,
        currency: "USD",
        variants: [
            {
                id: "4182",
                title: "",
                options: [],
                sku: "MUG-01",
                barcode: "",
                price: 18,
                compareAtPrice: null,
                trackInventory: true,
                inventory: 5,
                allowBackorder: false,
            },
        ],
        createdAt: "2026-11-02T10:00:00.000Z",
        updatedAt: "2026-12-01T10:00:00.000Z",
    },
    {
        id: "904",
        handle: "linen-apron",
        title: "Linen Apron",
        description: "Washed linen, two pockets.",
        status: "active",
        type: "Kitchen",
        vendor: "Demo Shop",
        tags: ["aprons"],
        images: [],
        options: [{ name: "Color", values: ["Sand", "Olive"] }],
        collectionIds: [],
        priceMin: 42,
        priceMax: 42,
        currency: "USD",
        variants: [
            {
                id: "4190",
                title: "Sand",
                options: ["Sand"],
                sku: "APR-SAND",
                barcode: "",
                price: 42,
                compareAtPrice: null,
                trackInventory: true,
                inventory: 12,
                allowBackorder: false,
            },
            {
                id: "4191",
                title: "Olive",
                options: ["Olive"],
                sku: "APR-OLIVE",
                barcode: "",
                price: 42,
                compareAtPrice: 48,
                trackInventory: true,
                inventory: 2,
                allowBackorder: false,
            },
        ],
        createdAt: "2026-11-02T10:00:00.000Z",
        updatedAt: "2026-12-01T10:00:00.000Z",
    },
];

let n = 1041;
export const order = (over = {}) => {
    n += 1;
    return {
        id: String(n),
        number: n,
        name: `#${n}`,
        status: "open",
        paymentStatus: "paid",
        fulfillmentStatus: "unfulfilled",
        currency: "USD",
        subtotal: 36,
        discountTotal: 0,
        shippingTotal: 5,
        taxTotal: 0,
        total: 41,
        refunded: 0,
        discountCode: null,
        payment: { method: "card", label: "Card" },
        customer: { name: "Ana Silva", email: "ana@example.com", phone: "" },
        shippingAddress: {
            name: "Ana Silva",
            line1: "1 Market Street",
            city: "Springfield",
            region: "",
            postcode: "10001",
            country: "US",
        },
        billingAddress: null,
        shippingMethod: { kind: "ship", name: "Standard", price: 5 },
        note: "",
        tags: [],
        lines: [
            {
                id: "l1",
                productId: "903",
                variantId: "4182",
                title: "Stoneware Mug",
                variantTitle: "",
                sku: "MUG-01",
                qty: 2,
                price: 18,
                total: 36,
                fulfilled: 0,
            },
        ],
        fulfillments: [],
        source: { recorded: false },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        test: false,
        ...over,
    };
};

export const booking = (over = {}) => ({
    id: "812",
    serviceId: "cut",
    service: "Haircut",
    staffId: null,
    staff: "",
    startsAt: "2026-12-20T10:00:00.000Z",
    endsAt: "2026-12-20T11:00:00.000Z",
    status: "confirmed",
    customer: { name: "Ana Silva", email: "ana@example.com", phone: "", note: "" },
    currency: "USD",
    price: 0,
    paid: 0,
    refunded: 0,
    payStatus: "none",
    source: { recorded: false },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...over,
});

/** The sample data each event carries. This is what `vorjo-gear dev --send <event>` sends. */
export const dataFor = (event, state) => {
    const p = state.products[0],
        v = p.variants[0];
    switch (event) {
        case "order.created":
            return order({
                paymentStatus: "pending",
            });
        case "order.paid":
            return order();
        case "order.fulfilled": {
            const o = order({
                fulfillmentStatus: "fulfilled",
            });
            const f = {
                id: "f1",
                lines: [{ lineId: "l1", qty: 2 }],
                carrier: "Post",
                trackingNumber: "TRACK123",
                trackingUrl: "https://tracking.example.com/TRACK123",
                status: "shipped",
                createdAt: new Date().toISOString(),
            };
            return { ...o, fulfillments: [f], fulfillment: f };
        }
        case "order.refunded":
            return {
                ...order({
                    paymentStatus: "refunded",
                    refunded: 41,
                }),
                refund: { amount: 41, reason: "Changed their mind" },
            };
        case "order.cancelled":
            return order({
                status: "cancelled",
                paymentStatus: "pending",
            });
        case "order.disputed":
            return {
                ...order(),
                dispute: {
                    id: "1",
                    provider: "gear",
                    label: "Acme Pay",
                    status: "needs_response",
                    reason: "not_received",
                    amount: 41,
                    currency: "USD",
                    fee: null,
                    feeCurrency: null,
                    respondBy: new Date(Date.now() + 7 * 86400e3).toISOString(),
                    lost: 0,
                    url: null,
                    handledByProvider: false,
                    blocksRefund: true,
                    createdAt: new Date().toISOString(),
                    closedAt: null,
                },
            };
        case "settings.updated":
            return { installId: "1", changed: [], values: {}, by: "Owner" };
        case "product.updated":
            return p;
        case "customer.created":
            return { email: "ana@example.com", name: "Ana Silva", phone: "", orders: 1, spent: 41 };
        case "booking.created":
            return booking();
        case "booking.cancelled":
            return booking({
                status: "cancelled",
            });
        case "inventory.low":
            return {
                variantId: v.id,
                productId: p.id,
                product: p.title,
                variant: v.title,
                sku: v.sku,
                inventory: Math.min(v.inventory, 2),
                threshold: 3,
            };
        default:
            return {};
    }
};
