// The server side of a guest chat in your own app. It stands between the guest's browser and the Runnr.ai API:
// it keeps the API key, knows which guest is which, and passes on only that guest's chat.
//
//   browser ──► this server ──► Runnr.ai API
//   browser ◄── this server ◄── Runnr.ai (webhook, or polling)
//
// It has no dependencies: Node 22 or newer runs it as it is.

import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

import { RunnrError, createClient } from "./runnr.js";
import { verifyDelivery } from "./webhooks.js";

try {
  process.loadEnvFile(new URL(".env", import.meta.url));
} catch {
  // No .env: the sample runs against the mock API (npm run mock).
}

const config = {
  port: Number(process.env.PORT || 3000),
  apiKey: process.env.RUNNR_API_KEY || "rk_mock_api_key",
  apiUrl: process.env.RUNNR_API_URL || (process.env.RUNNR_API_KEY ? "https://app.runnr.ai" : "http://localhost:8787"),
  accommodationId: process.env.RUNNR_ACCOMMODATION_ID || "c7214abc-9ba5-464b-95f2-24bc91fb0fb5",
  webhookSecret: process.env.RUNNR_WEBHOOK_SECRET || null,
  pollMilliseconds: Number(process.env.POLL_SECONDS || 3) * 1000,
  demoGuest: {
    pms_stay_id: process.env.DEMO_PMS_STAY_ID || undefined,
    pms_person_id: process.env.DEMO_PMS_PERSON_ID || undefined,
    first_name: process.env.DEMO_FIRST_NAME || undefined,
    language: process.env.DEMO_LANGUAGE || undefined,
  },
};

const runnr = createClient({ apiKey: config.apiKey, baseUrl: config.apiUrl });
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // What upload_file accepts.
const PUBLIC_FOLDER = fileURLToPath(new URL("public/", import.meta.url));

// ─── Who is who ──────────────────────────────────────────────────────────────────────────────────────────────────
// Your app already knows its guest: they are logged in, or opened a link of their booking. This sample has no
// login, so a cookie stands in for it. What matters is that the stay and person of a chat are stored on the
// server, with the guest they belong to. Never take a stay_id or person_id from the browser: with another
// guest's IDs, a browser would read another guest's chat.

const chatsBySession = new Map(); // session ID → { stayId, personId, firstName, embeddedChatUrl }

function sessionIdOf(request) {
  return /(?:^|;\s*)chat_session=([\w-]+)/.exec(request.headers.cookie ?? "")?.[1] ?? null;
}

// Step 1: start the chat, once per guest. With PMS IDs, calling start_guest_chat again returns the same chat.
// Without them every call starts a new one, so the IDs of an anonymous guest's chat must be stored: in your
// database, where this sample uses memory and forgets them when it restarts.
async function startChat(request, response) {
  let sessionId = sessionIdOf(request);
  if (!sessionId || !chatsBySession.has(sessionId)) {
    const chat = await runnr.startGuestChat({ accommodation_id: config.accommodationId, ...config.demoGuest });
    sessionId = randomUUID();
    chatsBySession.set(sessionId, {
      stayId: chat.stay.id,
      personId: chat.person.id,
      firstName: chat.person.first_name,
      // This link signs the guest in, so it is a secret: it goes to this guest only, and is never logged.
      embeddedChatUrl: chat.person.embedded_chat_url,
    });
    response.setHeader("Set-Cookie", `chat_session=${sessionId}; Path=/; HttpOnly; SameSite=Lax`);
  }
  const chat = chatsBySession.get(sessionId);
  sendJson(response, 200, { first_name: chat.firstName, embedded_chat_url: chat.embeddedChatUrl });
}

function chatOf(request) {
  const chat = chatsBySession.get(sessionIdOf(request));
  if (!chat) throw new HttpError(401, "no_chat", "Start the chat first.");
  return chat;
}

// ─── What the guest sees ─────────────────────────────────────────────────────────────────────────────────────────

// A stay holds every message between the guest and the accommodation, also those on WhatsApp, email or
// Booking.com. The chat of your app is the `guest_portal` channel. An outbound message that is `failed` or
// `skipped` never reached the guest.
function isShownInChat(message) {
  if (message.channel !== "guest_portal") return false;
  return !(message.direction === "outbound" && ["failed", "skipped"].includes(message.status));
}

// The fields of a message that a chat needs, under the names the API gives them. The rest is for staff
// (`translation`, `is_unread`, `sent_by_user_id`) and stays on the server.
function forBrowser(message) {
  return {
    id: message.id,
    direction: message.direction, // "inbound": the guest wrote it. "outbound": it is for the guest.
    sender: message.sender, // "guest", "assistant", "staff" or "automation". More can be added.
    content: message.content, // Plain text. "" for a message of only files.
    attachments: message.attachments.map((attachment, index) => ({
      type: attachment.type, // "image", "document", "video" or "audio". More can be added.
      mime_type: attachment.mime_type,
      filename: attachment.filename,
      url: attachment.url, // Works without an API key, until url_expires_at. Null for a file only the channel has.
      // An address of this server that always leads to the file, also after `url` has expired.
      fresh_url: attachment.url ? `/api/chat/messages/${message.id}/attachments/${index}` : null,
    })),
    created_at: message.created_at, // The place of the message in the conversation.
    // An unread guest message waits for a staff member: the assistant won't answer it.
    waits_for_staff: message.direction === "inbound" && message.is_unread,
  };
}

// ─── Step 2: send what the guest writes ──────────────────────────────────────────────────────────────────────────

async function sendMessage(request, response) {
  const chat = chatOf(request);
  const { text, file_ids, client_message_id } = JSON.parse(await readBody(request, 64 * 1024));
  // The browser makes client_message_id once per message and sends it again when it retries, so a message
  // that did arrive the first time is never added twice.
  const message = await runnr.sendMessageAsPerson({
    stay_id: chat.stayId,
    person_id: chat.personId,
    text: text ?? "",
    file_ids: file_ids ?? [],
    client_message_id,
  });
  feeds.get(chat.stayId)?.publish(message); // For the other tabs and devices of the guest.
  sendJson(response, 201, forBrowser(message));
}

// A photo or PDF goes to upload_file first. Its `id` then goes in `file_ids` of the message.
async function uploadFile(request, response) {
  const chat = chatOf(request);
  const bytes = await readBody(request, MAX_UPLOAD_BYTES);
  const filename = decodeURIComponent(request.headers["x-filename"] ?? "file");
  const file = await runnr.uploadFile({
    stayId: chat.stayId,
    personId: chat.personId,
    file: new Blob([bytes]),
    filename,
  });
  sendJson(response, 201, { id: file.id });
}

// ─── Step 3: show the answers ────────────────────────────────────────────────────────────────────────────────────
// The browser keeps one connection open (server-sent events) and gets every message of its chat over it: first
// the history, then each new message. The new messages reach this server in one of two ways:
//
// - A webhook for message.created and message.updated. Use this in production: no requests while nothing happens.
// - Polling list_messages, while a guest has the chat open. Fine to start with, but every open chat costs a
//   request each few seconds, and an API key may make 250 requests per minute.

const feeds = new Map(); // stay ID → feed

function feedOf(stayId) {
  if (!feeds.has(stayId)) feeds.set(stayId, createFeed(stayId));
  return feeds.get(stayId);
}

function createFeed(stayId) {
  const browsers = new Set();
  const published = new Map(); // message ID → the state of the message the browsers last got
  let newestCreatedAt;
  let pollTimer = null;

  // Returns what the browsers should get of a message, or null when they have it already or shouldn't see it.
  // Polls and webhooks bring the same message more than once.
  function changed(message) {
    if (!newestCreatedAt || Date.parse(message.created_at) > Date.parse(newestCreatedAt)) {
      newestCreatedAt = message.created_at;
    }
    if (!isShownInChat(message)) return null;
    const view = forBrowser(message);
    // A signed attachment URL is new on every read, so it doesn't count as a change.
    const state = JSON.stringify({ ...view, attachments: view.attachments.map(({ url, ...rest }) => rest) });
    if (published.get(message.id) === state) return null;
    published.set(message.id, state);
    return JSON.stringify(view);
  }

  function publish(message) {
    const data = changed(message);
    if (data) for (const browser of browsers) browser.write(`event: message\ndata: ${data}\n\n`);
  }

  async function poll() {
    try {
      // created_after includes the message of that moment, so the newest one comes back each time.
      for (const message of await runnr.listMessages(stayId, { createdAfter: newestCreatedAt })) publish(message);
    } catch (error) {
      console.error("Polling failed:", describe(error));
    }
    if (browsers.size > 0) pollTimer = setTimeout(poll, config.pollMilliseconds);
  }

  return {
    publish,
    async connect(response) {
      response.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "X-Accel-Buffering": "no", // For a proxy such as nginx: don't hold events back.
      });
      browsers.add(response);
      response.on("close", () => {
        browsers.delete(response);
        if (browsers.size === 0) {
          clearTimeout(pollTimer);
          pollTimer = null;
          feeds.delete(stayId);
        }
      });
      // The history, with fresh attachment URLs. The browser adds it to what it has, so a reconnect is harmless.
      const history = await runnr.listMessages(stayId);
      history.forEach(changed);
      response.write(`event: history\ndata: ${JSON.stringify(history.filter(isShownInChat).map(forBrowser))}\n\n`);
      if (!config.webhookSecret && pollTimer === null) pollTimer = setTimeout(poll, config.pollMilliseconds);
    },
  };
}

// The webhook of Runnr.ai. Add it under Settings → API keys → your key → Webhooks, for message.created and
// message.updated. Guide: https://docs.runnr.ai/api/webhooks/
async function receiveWebhook(request, response) {
  const rawBody = await readBody(request, 1024 * 1024);
  let delivery;
  try {
    delivery = verifyDelivery(config.webhookSecret, request.headers, rawBody);
  } catch (error) {
    throw new HttpError(400, "invalid_signature", error.message);
  }
  // Answer first, within 10 seconds, and do the work after: Runnr.ai sends a delivery again when it gets no 2xx.
  response.writeHead(204).end();
  for (const event of delivery.data) {
    if (event.type !== "message.created" && event.type !== "message.updated") continue; // Ignore unknown types.
    if (!feeds.has(event.data.stay_id)) continue; // No guest has this chat open.
    // Events can arrive twice, late and out of order, and the attachment URLs in an old event have expired.
    // So the event only says which message changed: read the message itself for its state of now.
    runnr
      .getMessage(event.data.id)
      .then((message) => feeds.get(message.stay_id)?.publish(message))
      .catch((error) => console.error("Reading a message failed:", describe(error)));
  }
}

// An attachment URL of a file the guest uploaded works for an hour. This address never expires: it gets the
// message again, checks that it is of this guest's chat, and redirects to the URL of now.
async function redirectToAttachment(request, response, messageId, index) {
  const chat = chatOf(request);
  const message = await runnr.getMessage(messageId);
  const url = message.stay_id === chat.stayId ? message.attachments[index]?.url : null;
  if (!url) throw new HttpError(404, "not_found", "No such file in this chat.");
  response.writeHead(302, { Location: url, "Cache-Control": "private, max-age=3000" }).end();
}

// ─── The web server ──────────────────────────────────────────────────────────────────────────────────────────────

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function route(request, response) {
  const { pathname } = new URL(request.url, "http://localhost");
  const call = `${request.method} ${pathname}`;
  if (call === "POST /api/chat") return startChat(request, response);
  if (call === "GET /api/chat/events") return feedOf(chatOf(request).stayId).connect(response);
  if (call === "POST /api/chat/messages") return sendMessage(request, response);
  if (call === "POST /api/chat/files") return uploadFile(request, response);
  if (call === "POST /webhooks/runnr" && config.webhookSecret) return receiveWebhook(request, response);
  const attachment = /^\/api\/chat\/messages\/([\w-]+)\/attachments\/(\d+)$/.exec(pathname);
  if (request.method === "GET" && attachment) {
    return redirectToAttachment(request, response, attachment[1], Number(attachment[2]));
  }
  if (request.method === "GET") return sendStaticFile(response, pathname);
  throw new HttpError(404, "not_found", "Not found.");
}

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
};

async function sendStaticFile(response, pathname) {
  const file = normalize(join(PUBLIC_FOLDER, pathname === "/" ? "index.html" : pathname));
  if (!file.startsWith(PUBLIC_FOLDER) || !CONTENT_TYPES[extname(file)]) {
    throw new HttpError(404, "not_found", "Not found.");
  }
  const content = await readFile(file).catch(() => {
    throw new HttpError(404, "not_found", "Not found.");
  });
  response.writeHead(200, { "Content-Type": CONTENT_TYPES[extname(file)] }).end(content);
}

function sendJson(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
}

async function readBody(request, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) throw new HttpError(413, "too_large", "The request is too large.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function describe(error) {
  return error instanceof RunnrError
    ? `${error.status} ${error.code}: ${error.message} (${error.requestId})`
    : error.stack || String(error);
}

createServer(async (request, response) => {
  try {
    await route(request, response);
  } catch (error) {
    if (!(error instanceof HttpError)) console.error(`${request.method} ${request.url} failed:`, describe(error));
    if (response.headersSent) return response.end();
    // The browser gets the stable `code` of a Runnr.ai error to pick its own text for the guest with, such as
    // for `chat_unavailable`. The `message` of an error is written for a developer, not for a guest.
    if (error instanceof HttpError) return sendJson(response, error.status, { error: { code: error.code } });
    if (error instanceof RunnrError && error.status < 500 && ![401, 403, 429].includes(error.status)) {
      return sendJson(response, error.status, { error: { code: error.code } });
    }
    sendJson(response, 502, { error: { code: "unavailable" } });
  }
}).listen(config.port, () => {
  console.log(`Guest chat: http://localhost:${config.port}`);
  console.log(`Runnr.ai API: ${config.apiUrl}`);
  console.log(
    config.webhookSecret
      ? "New messages: from the webhook POST /webhooks/runnr"
      : `New messages: polling every ${config.pollMilliseconds / 1000} seconds`,
  );
});
