// Pretend to be the till and sell one item.
// Try it while `npm run dev` is running:  npm run sale -- MUG-01

// Read the .env file if there is one, so we use the same POS_KEY and PORT as the server.
try {
    process.loadEnvFile();
} catch {
    // No .env file yet. That's fine.
}

const sku = process.argv[2] || "MUG-01";
const port = Number(process.env.PORT) || 3000;

const response = await fetch(`http://127.0.0.1:${port}/pos/sale`, {
    method: "POST",
    headers: {
        "content-type": "application/json",
        "x-pos-key": process.env.POS_KEY || "dev-pos-key",
    },
    body: JSON.stringify({
        saleId: `T${Date.now()}`,
        lines: [{ sku, qty: 1 }],
    }),
});

console.log(response.status, await response.text());
