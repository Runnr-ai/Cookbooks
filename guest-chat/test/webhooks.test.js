import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";

import { verifyDelivery } from "../webhooks.js";

const secret = `whsec_${Buffer.from("a signing secret of 32 bytes long").toString("base64")}`;
const body = JSON.stringify({ object: "list", data: [{ object: "event", id: "1", type: "message.created" }] });

function headersFor(timestamp, signedBody = body) {
  const key = Buffer.from(secret.slice("whsec_".length), "base64");
  const signature = createHmac("sha256", key).update(`msg_1.${timestamp}.${signedBody}`).digest("base64");
  return { "webhook-id": "msg_1", "webhook-timestamp": String(timestamp), "webhook-signature": `v1,${signature}` };
}

const now = () => Math.floor(Date.now() / 1000);

test("a signed delivery is returned as its list of events", () => {
  assert.equal(verifyDelivery(secret, headersFor(now()), Buffer.from(body)).data[0].type, "message.created");
});

test("one matching signature of several is enough", () => {
  const headers = headersFor(now());
  headers["webhook-signature"] = `v1,${Buffer.alloc(32).toString("base64")} ${headers["webhook-signature"]}`;
  assert.ok(verifyDelivery(secret, headers, Buffer.from(body)));
});

test("a changed body is refused", () => {
  assert.throws(() => verifyDelivery(secret, headersFor(now()), Buffer.from(body.replace("created", "updated"))));
});

test("an old delivery is refused", () => {
  assert.throws(() => verifyDelivery(secret, headersFor(now() - 600), Buffer.from(body)), /too old/);
});

test("a delivery without signature headers is refused", () => {
  assert.throws(() => verifyDelivery(secret, {}, Buffer.from(body)), /missing/);
});
