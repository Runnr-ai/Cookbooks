// A stand-in for the Runnr.ai API, to try the sample without an API key: npm run mock
//
// It answers the five calls of a guest chat with bodies of the same shape as the real API, and plays the
// accommodation: an "assistant" that answers every message, and "staff" when the guest asks for a person. It keeps
// everything in memory and checks far less than the real API does. Don't build against its behaviour: the
// reference is https://docs.runnr.ai/api/reference/
//
// Things to write in the chat: "menu" for an answer with a PDF, "map" for one with a photo, "person" for staff.
//
// To try webhooks, set MOCK_WEBHOOK_URL (such as http://localhost:3000/webhooks/runnr) and MOCK_WEBHOOK_SECRET
// (whsec_ and base64), and start the sample with the same secret in RUNNR_WEBHOOK_SECRET.

import { createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { crc32, deflateSync } from "node:zlib";

const PORT = Number(process.env.MOCK_PORT || 8787);
const ORIGIN = `http://localhost:${PORT}`;
const URL_LIFETIME_SECONDS = Number(process.env.MOCK_URL_LIFETIME_SECONDS || 3600);
const WEBHOOK_URL = process.env.MOCK_WEBHOOK_URL;
const WEBHOOK_SECRET = process.env.MOCK_WEBHOOK_SECRET;

const chats = new Map(); // stay ID → { person, stay, isHandledByStaff }
const messages = []; // oldest first
const files = new Map(); // file ID → { stay_id, person_id, type, mime_type, filename, bytes, messageId }

// ─── The calls ───────────────────────────────────────────────────────────────────────────────────────────────────

function startGuestChat(body) {
  if (Boolean(body.pms_stay_id) !== Boolean(body.pms_person_id)) {
    throw new ApiError(400, "incomplete_pms_ids", "Send pms_stay_id and pms_person_id together, or leave both out.");
  }
  const existing = [...chats.values()].find(
    (chat) => body.pms_stay_id && chat.stay.pms_stay_id === body.pms_stay_id,
  );
  if (existing) return [200, guestChat(existing)];
  const now = new Date().toISOString();
  const accessCode = randomUUID().replaceAll("-", "").slice(0, 16);
  const person = {
    object: "person",
    id: randomUUID(),
    pms_person_id: body.pms_person_id ?? null,
    first_name: body.first_name ?? null,
    last_name: body.last_name ?? null,
    language: body.language ?? "en-GB",
    guest_portal_url: `${ORIGIN}/guest-app/access/${accessCode}/`,
    embedded_chat_url: `${ORIGIN}/guest-app/access/${accessCode}/chat/`,
    created_at: now,
    updated_at: now,
  };
  const stay = {
    object: "stay",
    id: randomUUID(),
    accommodation_id: body.accommodation_id,
    pms_stay_id: body.pms_stay_id ?? null,
    reservation_id: null,
    pms_reservation_id: null,
    confirmation_number: null,
    source_reservation_id: null,
    status: "unknown",
    check_in_date: null,
    check_out_date: null,
    room_name: null,
    booker: null,
    guests: [person],
    created_at: now,
    updated_at: now,
  };
  const chat = { person, stay, isHandledByStaff: false };
  chats.set(stay.id, chat);
  return [201, guestChat(chat)];
}

function guestChat(chat) {
  const status = chat.stay.pms_stay_id ? "waiting_for_pms" : "anonymous";
  return { object: "guest_chat", status, person: chat.person, stay: chat.stay };
}

function uploadFile(form) {
  const chat = chatOf(form.get("stay_id"), form.get("person_id"));
  const file = form.get("file");
  if (!file || typeof file === "string") throw new ApiError(400, "missing_param", "file is missing.", "file");
  return file.arrayBuffer().then((buffer) => {
    const bytes = Buffer.from(buffer);
    if (bytes.length === 0) throw new ApiError(400, "empty_file", "The file is empty.", "file");
    if (bytes.length > 10 * 1024 * 1024) {
      throw new ApiError(400, "file_too_large", "The file is larger than 10 MB.", "file");
    }
    const kind = kindOf(bytes);
    if (!kind) {
      throw new ApiError(
        400,
        "unsupported_file_type",
        "Only JPEG, PNG and WebP images and PDF files can be sent. The type is read from the file itself.",
        "file",
      );
    }
    const id = randomUUID();
    files.set(id, { stay_id: chat.stay.id, person_id: chat.person.id, ...kind, filename: file.name, bytes });
    return [
      201,
      {
        object: "file",
        id,
        stay_id: chat.stay.id,
        person_id: chat.person.id,
        ...kind,
        filename: file.name,
        byte_size: bytes.length,
        created_at: new Date().toISOString(),
      },
    ];
  });
}

// The type comes from the first bytes of the file, as in the real API.
function kindOf(bytes) {
  const head = bytes.subarray(0, 12).toString("latin1");
  if (head.startsWith("\xff\xd8\xff")) return { type: "image", mime_type: "image/jpeg" };
  if (head.startsWith("\x89PNG\r\n\x1a\n")) return { type: "image", mime_type: "image/png" };
  if (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP") return { type: "image", mime_type: "image/webp" };
  if (head.startsWith("%PDF-")) return { type: "document", mime_type: "application/pdf" };
  return null;
}

function sendMessageAsPerson(body) {
  const chat = chatOf(body.stay_id, body.person_id);
  if (!body.client_message_id) {
    throw new ApiError(400, "missing_param", "client_message_id is missing.", "client_message_id");
  }
  const existing = messages.find(
    (message) => message.stay_id === chat.stay.id && message.clientMessageId === body.client_message_id,
  );
  if (existing) return [200, messageOut(existing)];
  const text = (body.text ?? "").trim();
  const fileIds = body.file_ids ?? [];
  if (!text && fileIds.length === 0) {
    throw new ApiError(400, "empty_message", "The message is empty. Send text, file_ids, or both.", "text");
  }
  for (const fileId of fileIds) {
    const file = files.get(fileId);
    if (!file || file.stay_id !== chat.stay.id) {
      throw new ApiError(400, "file_not_found", `No file of this guest and stay has this ID: ${fileId}.`, "file_ids");
    }
    if (file.messageId) {
      throw new ApiError(400, "file_already_sent", "Another message already carries this file.", "file_ids");
    }
  }
  const message = addMessage(chat, {
    direction: "inbound",
    sender: "guest",
    content: text,
    fileIds,
    status: "received",
    is_unread: chat.isHandledByStaff,
    clientMessageId: body.client_message_id,
  });
  for (const fileId of fileIds) files.get(fileId).messageId = message.id;
  answer(chat, message);
  return [201, messageOut(message)];
}

function listMessages(query) {
  const stayId = query.get("stay_id");
  if (!stayId) throw new ApiError(400, "missing_param", "list_messages needs stay_id.", "stay_id");
  const createdAfter = query.get("created_after");
  const data = messages
    .filter((message) => message.stay_id === stayId)
    .filter((message) => !createdAfter || Date.parse(message.created_at) >= Date.parse(createdAfter))
    .reverse()
    .map(messageOut);
  return [200, { object: "list", data, has_more: false, next_cursor: null }];
}

function getMessage(messageId) {
  const message = messages.find((other) => other.id === messageId);
  if (!message) throw new ApiError(404, "message_not_found", "No message your API key can read has this ID.");
  return [200, messageOut(message)];
}

// ─── The accommodation ───────────────────────────────────────────────────────────────────────────────────────────

function answer(chat, guestMessage) {
  const text = guestMessage.content.toLowerCase();
  if (/\b(person|human|staff|someone)\b/.test(text) && !chat.isHandledByStaff) {
    reply(chat, guestMessage, 1500, {
      content: "Of course. I've asked my colleagues at reception to take over. They answer you here.",
    });
    chat.isHandledByStaff = true;
    return;
  }
  if (chat.isHandledByStaff) {
    reply(chat, guestMessage, 6000, {
      sender: "staff",
      sent_by_user_id: "4c1d2e3f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
      content: "Hi, this is Sam from reception. How can I help?",
    });
    return;
  }
  if (guestMessage.fileIds.length > 0) {
    reply(chat, guestMessage, 2000, { content: "Thank you, I've passed it on to reception." });
  } else if (text.includes("menu")) {
    reply(chat, guestMessage, 2000, {
      content: "Here is the breakfast menu.",
      attachments: [staffFile("document", "application/pdf", "breakfast-menu.pdf")],
    });
  } else if (/\b(map|photo|picture|where)\b/.test(text)) {
    reply(chat, guestMessage, 2000, {
      content: "The entrance of the car park is behind the building.",
      attachments: [staffFile("image", "image/png", "car-park.png")],
    });
  } else {
    reply(chat, guestMessage, 2000, {
      content:
        "Breakfast is served from 7:00 to 10:30 in the restaurant on the ground floor.\n\n" +
        "You can book a table here: https://example.com/restaurant",
    });
  }
}

// An answer is first "pending", then "sent", as in the real API.
function reply(chat, guestMessage, afterMilliseconds, fields) {
  setTimeout(() => {
    const message = addMessage(chat, {
      direction: "outbound",
      sender: "assistant",
      status: "pending",
      in_reply_to_message_id: fields.sender === "staff" ? null : guestMessage.id,
      ...fields,
    });
    setTimeout(() => {
      message.status = "sent";
      message.created_at = new Date().toISOString();
      sendEvent("message.updated", chat, message);
    }, 200);
  }, afterMilliseconds);
}

// A file the accommodation sends has a URL that keeps working, and no file_id.
function staffFile(type, mime_type, filename) {
  return { file_id: null, type, mime_type, filename, url: `${ORIGIN}/mock-files/${filename}`, url_expires_at: null };
}

function addMessage(chat, fields) {
  const now = new Date().toISOString();
  const message = {
    id: randomUUID(),
    stay_id: chat.stay.id,
    person_id: chat.person.id,
    sent_by_user_id: null,
    content: "",
    fileIds: [],
    attachments: [],
    is_unread: false,
    in_reply_to_message_id: null,
    created_at: now,
    sent_at: fields.direction === "inbound" ? now : null,
    received_at: fields.direction === "inbound" ? now : null,
    ...fields,
  };
  messages.push(message);
  sendEvent("message.created", chat, message);
  return message;
}

function messageOut(message) {
  const expiresAt = Math.floor(Date.now() / 1000) + URL_LIFETIME_SECONDS;
  return {
    object: "message",
    id: message.id,
    stay_id: message.stay_id,
    person_id: message.person_id,
    direction: message.direction,
    sender: message.sender,
    sent_by_user_id: message.sent_by_user_id,
    channel: "guest_portal",
    channel_message_id: null,
    content: message.content,
    attachments: [
      // A file the guest uploaded has a signed URL, which is new on every read and works for an hour.
      ...message.fileIds.map((fileId) => {
        const file = files.get(fileId);
        return {
          file_id: fileId,
          type: file.type,
          mime_type: file.mime_type,
          filename: file.filename,
          url: `${ORIGIN}/mock-uploads/${fileId}?expires=${expiresAt}&signature=${sign(`${fileId}.${expiresAt}`)}`,
          url_expires_at: new Date(expiresAt * 1000).toISOString(),
        };
      }),
      ...message.attachments,
    ],
    language: "en-GB",
    translation: null,
    translation_language: null,
    status: message.status,
    is_unread: message.is_unread,
    read_at: null,
    in_reply_to_message_id: message.in_reply_to_message_id,
    created_at: message.created_at,
    sent_at: message.sent_at,
    received_at: message.received_at,
  };
}

// ─── Webhooks ────────────────────────────────────────────────────────────────────────────────────────────────────

const urlSigningKey = randomUUID();

function sign(content, key = urlSigningKey) {
  return createHmac("sha256", key).update(content).digest("base64url");
}

function sendEvent(type, chat, message) {
  if (!WEBHOOK_URL || !WEBHOOK_SECRET) return;
  const eventId = randomUUID();
  const body = JSON.stringify({
    object: "list",
    data: [
      {
        object: "event",
        id: eventId,
        type,
        created_at: new Date().toISOString(),
        api_version: "1",
        accommodation_id: chat.stay.accommodation_id,
        organization_id: null,
        data: messageOut(message),
      },
    ],
  });
  const timestamp = Math.floor(Date.now() / 1000);
  const key = Buffer.from(WEBHOOK_SECRET.replace(/^whsec_/, ""), "base64");
  const signature = createHmac("sha256", key).update(`msg_${eventId}.${timestamp}.${body}`).digest("base64");
  fetch(WEBHOOK_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "Runnr.ai-Webhooks/1",
      "webhook-id": `msg_${eventId}`,
      "webhook-timestamp": String(timestamp),
      "webhook-signature": `v1,${signature}`,
    },
    body,
  }).catch((error) => console.error(`The webhook ${WEBHOOK_URL} can't be reached: ${error.message}`));
}

// ─── The web server ──────────────────────────────────────────────────────────────────────────────────────────────

class ApiError extends Error {
  constructor(status, code, message, param = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.param = param;
  }
}

function chatOf(stayId, personId) {
  const chat = chats.get(stayId);
  if (!chat) throw new ApiError(404, "stay_not_found", "No stay where your API key can send messages has this stay_id.", "stay_id");
  if (chat.person.id !== personId) {
    throw new ApiError(404, "person_not_found", "No guest of this accommodation has this person_id.", "person_id");
  }
  return chat;
}

async function route(request, url) {
  const call = `${request.method} ${url.pathname}`;
  if (request.method === "GET" && url.pathname.startsWith("/mock-")) return file(url);
  if (request.method === "GET" && url.pathname.startsWith("/guest-app/access/")) return embeddedChat();
  if (!/^Bearer rk_\w+$/.test(request.headers.authorization ?? "")) {
    throw new ApiError(401, "invalid_api_key", "Send your API key as a bearer token in the Authorization header.");
  }
  // Request has the same body readers as fetch: json() and formData().
  const body = new Request(url, {
    method: request.method,
    headers: request.headers,
    body: request.method === "POST" ? request : undefined,
    duplex: "half",
  });
  if (call === "POST /api/v1/guest_chats") return startGuestChat(await body.json());
  if (call === "POST /api/v1/files") return uploadFile(await body.formData());
  if (call === "POST /api/v1/person_messages") return sendMessageAsPerson(await body.json());
  if (call === "GET /api/v1/messages") return listMessages(url.searchParams);
  if (request.method === "GET" && url.pathname.startsWith("/api/v1/messages/")) {
    return getMessage(url.pathname.split("/").at(-1));
  }
  throw new ApiError(404, "not_found", "The mock API doesn't have this endpoint.");
}

function file(url) {
  const name = url.pathname.split("/").at(-1);
  if (url.pathname.startsWith("/mock-files/")) {
    return name.endsWith(".pdf") ? [200, pdf(), "application/pdf"] : [200, png(), "image/png"];
  }
  const upload = files.get(name);
  const expires = url.searchParams.get("expires");
  const isSigned = url.searchParams.get("signature") === sign(`${name}.${expires}`);
  if (!upload || !isSigned || Number(expires) < Date.now() / 1000) return [403, "This URL has expired.", "text/plain"];
  return [200, upload.bytes, upload.mime_type];
}

function embeddedChat() {
  const page =
    '<body style="font: 15px system-ui; color: #667080; display: grid; place-items: center; height: 100vh; margin: 0">' +
    "<p>The chat of the Runnr.ai guest portal loads here.</p>";
  return [200, page, "text/html; charset=utf-8"];
}

// A small picture, made here so the mock needs no files: a soft gradient of 480 by 300 pixels.
function png() {
  const width = 480;
  const height = 300;
  const pixels = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * (width * 3 + 1) + 1 + x * 3;
      pixels[at] = 60 + Math.round((x / width) * 120);
      pixels[at + 1] = 110 + Math.round((y / height) * 90);
      pixels[at + 2] = 200;
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const checksum = Buffer.alloc(4);
    checksum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, checksum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8 bits per colour, RGB
  return Buffer.concat([
    Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// A one-page PDF that says "Breakfast menu".
function pdf() {
  const text = "BT /F1 24 Tf 72 720 Td (Breakfast menu) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let document = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = document.length;
    document += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const start = document.length;
  document += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  document += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  document += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(document);
}

createServer(async (request, response) => {
  const requestId = `req_${randomUUID().replaceAll("-", "").slice(0, 24)}`;
  try {
    const [status, body, contentType] = await route(request, new URL(request.url, ORIGIN));
    if (contentType) return response.writeHead(status, { "Content-Type": contentType }).end(body);
    response.writeHead(status, { "Content-Type": "application/json", "Request-Id": requestId });
    response.end(JSON.stringify(body));
  } catch (error) {
    if (!(error instanceof ApiError)) console.error(error);
    const status = error instanceof ApiError ? error.status : 500;
    response.writeHead(status, { "Content-Type": "application/json", "Request-Id": requestId });
    response.end(
      JSON.stringify({
        error: {
          code: error.code ?? "internal_error",
          message: error.message,
          param: error.param ?? null,
          request_id: requestId,
        },
      }),
    );
  }
}).listen(PORT, () => {
  console.log(`Mock Runnr.ai API: ${ORIGIN}`);
  if (WEBHOOK_URL && WEBHOOK_SECRET) console.log(`Sends webhook events to ${WEBHOOK_URL}`);
});
