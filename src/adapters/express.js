// Express (version 4 or 5), and anything else with the same (req, res, next) shape.
//
// Put the webhook route before express.json(). Otherwise the body gets parsed first, and the raw
// bytes that the signature covers are gone.
//
//   import express from "express";
//   import { expressWebhook } from "@vorjo/gear-sdk/express";
//
//   // Before app.use(express.json())
//   app.post("/webhooks", expressWebhook(gear));
//
// It also works after express.raw({ type: "application/json" }) on that route.
import { readRawBody } from "./node.js";

export const expressWebhook =
    (gear, { limit } = {}) =>
    async (req, res, next) => {
        try {
            let body;
            if (Buffer.isBuffer(req.body) || typeof req.body === "string") body = req.body;
            else if (req.body && typeof req.body === "object" && Object.keys(req.body).length) {
                return res.status(500).json({
                    error: 'The body was already parsed. Mount the Vorjo webhook route before express.json(), or use express.raw({ type: "application/json" }) on it.',
                });
            } else body = await readRawBody(req, limit);
            const r = await gear.webhook({
                body,
                headers: req.headers,
            });
            res.status(r.status).set(r.headers).send(r.body);
        } catch (e) {
            next(e);
        }
    };

/** Middleware that adds the admin page headers, so only the Admin Panel can show your page. */
export const adminPageHeaders = (gear) => (req, res, next) => {
    res.set(gear.adminPageHeaders());
    res.removeHeader("x-frame-options");
    next();
};
