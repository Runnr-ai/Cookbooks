// Runs a chat through the sample server and the mock API, once with polling and once with webhooks.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { after, test } from "node:test";

const processes = [];
after(() => processes.forEach((process) => process.kill()));

function start(file, env, readyText) {
  const child = spawn(process.execPath, [new URL(file, import.meta.url).pathname], {
    env: { ...process.env, ...env },
  });
  processes.push(child);
  return new Promise((resolve, reject) => {
    child.stdout.on("data", (data) => String(data).includes(readyText) && resolve());
    child.stderr.on("data", (data) => console.error(String(data)));
    child.on("exit", () => reject(new Error(`${file} stopped`)));
  });
}

// Reads server-sent events until `count` messages of the accommodation have arrived.
async function answers(response, count) {
  const found = [];
  let buffer = "";
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    buffer += chunk;
    const events = buffer.split("\n\n");
    buffer = events.pop();
    for (const event of events) {
      if (!event.startsWith("event: message")) continue;
      const message = JSON.parse(event.split("\ndata: ")[1]);
      if (message.direction === "outbound") found.push(message);
      if (found.length === count) return found;
    }
  }
}

async function chat(port) {
  const origin = `http://localhost:${port}`;
  const started = await fetch(`${origin}/api/chat`, { method: "POST" });
  assert.equal(started.status, 200);
  const headers = { Cookie: started.headers.get("set-cookie").split(";")[0] };
  const events = await fetch(`${origin}/api/chat/events`, { headers });

  const send = (body) =>
    fetch(`${origin}/api/chat/messages`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  const first = { text: "Could you send me the menu?", client_message_id: crypto.randomUUID() };
  const sent = await (await send(first)).json();
  assert.equal(sent.content, first.text);
  assert.equal((await (await send(first)).json()).id, sent.id, "a retry returns the same message");

  const photo = await (await fetch("http://localhost:" + mockPort + "/mock-files/car-park.png")).arrayBuffer();
  const upload = await fetch(`${origin}/api/chat/files`, {
    method: "POST",
    headers: { ...headers, "X-Filename": encodeURIComponent("tap photo.png") },
    body: photo,
  });
  assert.equal(upload.status, 201);
  const withPhoto = await send({ file_ids: [(await upload.json()).id], client_message_id: crypto.randomUUID() });
  const [attachment] = (await withPhoto.json()).attachments;
  assert.deepEqual([attachment.type, attachment.filename], ["image", "tap photo.png"]);
  const file = await fetch(origin + attachment.fresh_url, { headers });
  assert.equal(file.headers.get("content-type"), "image/png", "the server's address leads to the file");

  const notAFile = await fetch(`${origin}/api/chat/files`, { method: "POST", headers, body: "just text" });
  assert.equal((await notAFile.json()).error.code, "unsupported_file_type");

  const [menu, thanks] = await answers(events, 2);
  assert.equal(menu.attachments[0].type, "document");
  assert.equal(thanks.sender, "assistant");

  const other = await fetch(`${origin}/api/chat/events`);
  assert.equal(other.status, 401, "a browser without a chat gets nothing");
}

const mockPort = 18787;
const webhookSecret = `whsec_${Buffer.from("a signing secret of 32 bytes long").toString("base64")}`;
const sample = { RUNNR_API_KEY: "rk_test", RUNNR_API_URL: `http://localhost:${mockPort}`, POLL_SECONDS: "0.2" };

test("a chat, with polling and with webhooks", async () => {
  await start(
    "../mock/mock-runnr.js",
    { MOCK_PORT: mockPort, MOCK_WEBHOOK_URL: "http://localhost:13001/webhooks/runnr", MOCK_WEBHOOK_SECRET: webhookSecret },
    "Mock Runnr.ai API",
  );
  await start("../server.js", { ...sample, PORT: "13000", RUNNR_WEBHOOK_SECRET: "" }, "New messages: polling");
  await start("../server.js", { ...sample, PORT: "13001", RUNNR_WEBHOOK_SECRET: webhookSecret }, "New messages: from");
  await chat(13000);
  await chat(13001);
});
