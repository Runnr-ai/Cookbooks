// The browser side of the guest chat. It talks to the sample server only, never to the Runnr.ai API: the API key
// stays on the server. The part to copy is "Showing a message": what a message can hold and how to show each.

import { splitLinks } from "/linkify.js";

const list = document.getElementById("messages");
const notice = document.getElementById("notice");
const form = document.getElementById("form");
const textInput = document.getElementById("text");
const fileInput = document.getElementById("file");
const pickedFilesList = document.getElementById("files");

const MAX_FILES = 5; // What send_message_as_person takes in one message.
const MAX_FILE_BYTES = 10 * 1024 * 1024; // What upload_file takes.
const ANSWER_WAIT_MILLISECONDS = 90 * 1000;

// ─── Showing a message ───────────────────────────────────────────────────────────────────────────────────────────
// A message has `content`, which is text, and `attachments`, which are files. Either can be empty, never both.
// There are no other kinds: a link is a URL in the text, a photo is an attachment of type "image".

function renderMessage(message) {
  const item = document.createElement("li");
  // `direction` says on which side the message goes. "inbound": the guest wrote it.
  item.className = `message message--${message.direction === "inbound" ? "guest" : "accommodation"}`;

  const bubble = item.appendChild(document.createElement("div"));
  bubble.className = "message__bubble";
  for (const attachment of message.attachments) bubble.append(renderAttachment(attachment));
  if (message.content) bubble.append(renderText(message.content));

  const meta = item.appendChild(document.createElement("p"));
  meta.className = "message__meta";
  meta.textContent = `${senderLabel(message)} · ${formatTime(message.created_at)}`;
  return item;
}

// Text is plain text, with line breaks. Put it in the page as text, never as HTML: a guest can type "<script>".
// Here every part becomes a text node or a link, and the style sheet keeps the line breaks (white-space: pre-wrap).
function renderText(content) {
  const paragraph = document.createElement("p");
  paragraph.className = "message__text";
  for (const part of splitLinks(content)) {
    if (!part.href) {
      paragraph.append(part.text);
      continue;
    }
    const link = paragraph.appendChild(document.createElement("a"));
    link.href = part.href;
    link.textContent = part.text;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  }
  return paragraph;
}

// `type` says what a file is. Show the types you know, and anything else as a file to open: types can be added.
function renderAttachment(attachment) {
  if (!attachment.url) {
    // A file only the channel can give, such as a photo a guest sent on WhatsApp. Say that there was one.
    const placeholder = document.createElement("p");
    placeholder.className = "attachment attachment--unavailable";
    placeholder.textContent = attachment.filename || (attachment.type === "image" ? "Photo" : "File");
    return placeholder;
  }
  if (attachment.type === "image") {
    const link = fileLink(attachment);
    link.className = "attachment attachment--image";
    const image = link.appendChild(document.createElement("img"));
    image.alt = attachment.filename || "Photo";
    image.loading = "lazy";
    image.src = attachment.url;
    // The URL of an uploaded file stops working after an hour. The server has an address that keeps working.
    image.addEventListener("error", () => (image.src = attachment.fresh_url), { once: true });
    return link;
  }
  if (attachment.type === "video" || attachment.type === "audio") {
    const player = document.createElement(attachment.type);
    player.className = "attachment";
    player.controls = true;
    player.preload = "metadata";
    player.src = attachment.fresh_url;
    return player;
  }
  // "document", and every type this chat doesn't know.
  const link = fileLink(attachment);
  link.className = "attachment attachment--file";
  link.textContent = attachment.filename || "File";
  return link;
}

function fileLink(attachment) {
  const link = document.createElement("a");
  link.href = attachment.fresh_url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

// `sender` says who wrote an outbound message. Tell the guest when it is the AI assistant. Senders can be added,
// so an unknown one gets the neutral name.
function senderLabel(message) {
  if (message.direction === "inbound") return "You";
  return message.sender === "assistant" ? "AI assistant" : "Reception";
}

function formatTime(createdAt) {
  const date = new Date(createdAt);
  const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const isToday = date.toDateString() === new Date().toDateString();
  return isToday ? time : `${date.toLocaleDateString([], { day: "numeric", month: "short" })}, ${time}`;
}

// ─── The conversation ────────────────────────────────────────────────────────────────────────────────────────────
// Messages arrive more than once and not always in order: the history again after a reconnect, a message again
// when it changed. So the chat keeps them by `id` and orders them by `created_at`.

const shown = new Map(); // message ID → { state, element }

function show(message) {
  const state = JSON.stringify({ ...message, attachments: message.attachments.map(({ url, ...rest }) => rest) });
  const existing = shown.get(message.id);
  if (existing?.state === state) return;
  const isAtBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  const element = renderMessage(message);
  element.dataset.createdAt = message.created_at;
  existing?.element.remove();
  const next = [...list.children].find(
    (other) => !other.dataset.createdAt || Date.parse(other.dataset.createdAt) > Date.parse(message.created_at),
  );
  list.insertBefore(element, next ?? null);
  shown.set(message.id, { state, element });
  if (isAtBottom || message.direction === "inbound") scrollToBottom();
}

function scrollToBottom() {
  list.scrollTop = list.scrollHeight;
}

// While the guest waits for an answer, the chat shows that one is being written. The API has no "is typing":
// the assistant usually answers within seconds, so the dots show until an answer arrives, or for 90 seconds.
// When staff handle the chat themselves, the guest's message waits for them and the dots would be a lie.
const typing = document.createElement("li");
typing.className = "message message--accommodation message--typing";
typing.innerHTML = '<div class="message__bubble" aria-label="An answer is being written"><i></i><i></i><i></i></div>';
let typingTimer;

function expectAnswer(sentMessage) {
  stopExpectingAnswer();
  if (sentMessage.waits_for_staff) {
    showNotice("Your message is with reception. They answer here as soon as they can.");
    return;
  }
  list.append(typing);
  scrollToBottom();
  typingTimer = setTimeout(stopExpectingAnswer, ANSWER_WAIT_MILLISECONDS);
}

function stopExpectingAnswer() {
  clearTimeout(typingTimer);
  typing.remove();
  notice.hidden = true;
}

function showNotice(text) {
  notice.textContent = text;
  notice.hidden = false;
}

// ─── Sending ─────────────────────────────────────────────────────────────────────────────────────────────────────
// A message shows at once, as "Sending…". When sending fails it stays, with "Try again". Trying again sends the
// same client_message_id, so a message that did arrive the first time isn't added twice.

let sendsUnderWay = 0;
const arrivedWhileSending = [];

function sendNew(text, files) {
  const pending = { clientMessageId: crypto.randomUUID(), text, files, fileIds: [], element: null };
  send(pending);
}

async function send(pending) {
  renderPending(pending, "Sending…");
  sendsUnderWay += 1;
  try {
    // Files first: each upload gives an ID, and the message carries the IDs. A retry keeps the uploads that worked.
    for (const [index, file] of pending.files.entries()) {
      pending.fileIds[index] ??= (
        await api("/api/chat/files", {
          method: "POST",
          headers: { "Content-Type": "application/octet-stream", "X-Filename": encodeURIComponent(file.name) },
          body: file,
        })
      ).id;
    }
    const message = await api("/api/chat/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: pending.text,
        file_ids: pending.fileIds,
        client_message_id: pending.clientMessageId,
      }),
    });
    pending.element.remove();
    show(message);
    expectAnswer(message);
  } catch (error) {
    renderPending(pending, failureText(error.code), true);
  } finally {
    sendsUnderWay -= 1;
    if (sendsUnderWay === 0) arrivedWhileSending.splice(0).forEach(show);
  }
}

function renderPending(pending, status, hasFailed = false) {
  const item = document.createElement("li");
  item.className = `message message--guest message--pending${hasFailed ? " message--failed" : ""}`;
  const bubble = item.appendChild(document.createElement("div"));
  bubble.className = "message__bubble";
  for (const file of pending.files) {
    const name = bubble.appendChild(document.createElement("p"));
    name.className = "attachment attachment--unavailable";
    name.textContent = file.name;
  }
  if (pending.text) bubble.append(renderText(pending.text));
  const meta = item.appendChild(document.createElement("p"));
  meta.className = "message__meta";
  meta.textContent = status;
  if (hasFailed) {
    meta.append(" ", button("Try again", () => send(pending)), " ", button("Delete", () => item.remove()));
  }
  if (pending.element) pending.element.replaceWith(item);
  else list.append(item);
  pending.element = item;
  scrollToBottom();
}

function button(label, onClick) {
  const element = document.createElement("button");
  element.type = "button";
  element.className = "link-button";
  element.textContent = label;
  element.addEventListener("click", onClick);
  return element;
}

// The text for the guest comes from the error's code. The message of an API error is written for a developer.
function failureText(code) {
  if (code === "chat_unavailable") return "The chat is not available right now.";
  if (code === "unsupported_file_type") return "Only photos and PDF files can be sent.";
  if (code === "file_too_large" || code === "too_large") return "This file is larger than 10 MB.";
  if (code === "empty_file") return "This file is empty.";
  return "Not sent.";
}

// ─── The form ────────────────────────────────────────────────────────────────────────────────────────────────────

let pickedFiles = [];

fileInput.addEventListener("change", () => {
  const files = [...pickedFiles, ...fileInput.files];
  fileInput.value = "";
  if (files.some((file) => file.size > MAX_FILE_BYTES)) showNotice("A file can be 10 MB at most.");
  if (files.length > MAX_FILES) showNotice(`A message can have ${MAX_FILES} files at most.`);
  pickedFiles = files.filter((file) => file.size <= MAX_FILE_BYTES).slice(0, MAX_FILES);
  renderPickedFiles();
});

function renderPickedFiles() {
  pickedFilesList.replaceChildren(
    ...pickedFiles.map((file) => {
      const item = document.createElement("li");
      item.append(
        file.name,
        " ",
        button("Remove", () => {
          pickedFiles = pickedFiles.filter((other) => other !== file);
          renderPickedFiles();
        }),
      );
      return item;
    }),
  );
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = textInput.value.trim();
  if (!text && pickedFiles.length === 0) return; // A message needs text, files or both.
  sendNew(text, pickedFiles);
  textInput.value = "";
  textInput.style.height = "";
  pickedFiles = [];
  renderPickedFiles();
});

textInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    form.requestSubmit();
  }
});

textInput.addEventListener("input", () => {
  textInput.style.height = "";
  textInput.style.height = `${Math.min(textInput.scrollHeight, 160)}px`;
});

// ─── The connection with the server ──────────────────────────────────────────────────────────────────────────────

async function api(path, options) {
  let response = await fetch(path, options);
  if (response.status === 401) {
    // The server doesn't know this browser's chat (any more): start it, then try again.
    await startChat();
    response = await fetch(path, options);
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error("The request failed"), { code: body.error?.code });
  return body;
}

async function startChat() {
  const response = await fetch("/api/chat", { method: "POST" });
  if (!response.ok) throw Object.assign(new Error("The chat can't start"), { code: (await response.json()).error?.code });
}

async function open() {
  try {
    await startChat();
  } catch (error) {
    showNotice(failureText(error.code).replace("Not sent.", "The chat is not available right now."));
    form.hidden = error.code === "chat_unavailable";
    if (error.code !== "chat_unavailable") setTimeout(open, 5000);
    return;
  }
  const events = new EventSource("/api/chat/events");
  events.addEventListener("history", (event) => JSON.parse(event.data).forEach(show));
  events.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.direction === "outbound") stopExpectingAnswer();
    // The guest's own message also comes back from the server. While it is being sent, it already shows.
    if (message.direction === "inbound" && sendsUnderWay > 0) arrivedWhileSending.push(message);
    else show(message);
  });
  events.addEventListener("error", () => {
    // The browser reconnects by itself after a lost connection. After a refusal it gives up: start again.
    if (events.readyState === EventSource.CLOSED) setTimeout(open, 3000);
  });
}

open();
