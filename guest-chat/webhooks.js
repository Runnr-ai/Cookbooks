// Checks the signature of a webhook delivery of Runnr.ai, which follows Standard Webhooks
// (https://www.standardwebhooks.com). Guide: https://docs.runnr.ai/api/webhooks/
// The `standardwebhooks` package does the same; this is the check without a dependency.

import { createHmac, timingSafeEqual } from "node:crypto";

const MAX_CLOCK_DIFFERENCE_SECONDS = 5 * 60;

// Returns the delivery, a list of events, or throws when it doesn't come from Runnr.ai.
// `rawBody` is the request body exactly as it arrived, before any JSON parsing.
export function verifyDelivery(signingSecret, headers, rawBody) {
  const id = headers["webhook-id"];
  const timestamp = headers["webhook-timestamp"];
  const signatures = headers["webhook-signature"];
  if (!id || !timestamp || !signatures) throw new Error("A webhook header is missing");
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > MAX_CLOCK_DIFFERENCE_SECONDS) {
    throw new Error("The delivery is too old or too new");
  }
  const key = Buffer.from(signingSecret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.`).update(rawBody).digest();
  const isValid = signatures.split(" ").some((signature) => {
    const [version, value] = signature.split(",");
    const given = Buffer.from(value ?? "", "base64");
    return version === "v1" && given.length === expected.length && timingSafeEqual(given, expected);
  });
  if (!isValid) throw new Error("The signature doesn't match");
  return JSON.parse(rawBody);
}
