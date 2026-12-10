# What a message looks like, and how to show it

Every message of a chat has the same shape, whoever wrote it and whatever is in it. There is no "text message", "image message" or "link message" to tell apart. A message has two parts that matter for showing it:

- **`content`**: the text, as plain text. Empty (`""`) when the message is only files.
- **`attachments`**: the files, as a list. Empty (`[]`) when the message is only text.

A message always has at least one of the two, and can have both: a photo with a line of text under it is one message.

| What was sent | `content` | `attachments` | How to show it |
| --- | --- | --- | --- |
| Text | The text | `[]` | As text, with its line breaks |
| A link | The text, with the URL in it | `[]` | As text, with the URL turned into a link |
| A photo | `""`, or the text sent with it | One of `type` `image` | The picture, then the text |
| A PDF | `""`, or the text sent with it | One of `type` `document` | A file to open, with its name, then the text |
| Several files | `""`, or the text sent with them | One per file, at most 5 from a guest | Each file, then the text |

The same message comes back from every place the API gives you one: `send_message_as_person`, `list_messages`, `get_message` and the `data` of a `message.created` or `message.updated` webhook event. So one function that shows a message covers all of them. In the sample that function is `renderMessage` in [`public/chat.js`](public/chat.js).

The examples below leave out the fields that don't matter for showing a message. The full responses are in [`examples/`](examples/), and every field is described in the [API reference](https://docs.runnr.ai/api/reference/operations/get_message/).

## Text

```json
{
  "id": "9d2c7b1a-4e5f-4a6b-8c7d-0e1f2a3b4c5d",
  "direction": "inbound",
  "sender": "guest",
  "content": "Hi! What time is breakfast?\nAnd can I book a table?",
  "attachments": [],
  "created_at": "2026-12-01T09:41:12.118Z"
}
```

`content` is plain text: not HTML and not Markdown. To show it the way the Runnr.ai guest portal does:

- **Put it in the page as text, never as HTML.** A guest can type `<script>` or `<b>`, and it must show as exactly that. In a browser, set `textContent` or create text nodes. Don't build HTML from it and don't set `innerHTML`. React, Vue, SwiftUI and Jetpack Compose do this right when you give them the text as text.
- **Keep the line breaks.** A line break is `\n`, and an empty line between paragraphs is `\n\n`. In CSS, `white-space: pre-wrap` shows them.
- **Let long words wrap.** A long URL shouldn't widen the bubble: `overflow-wrap: anywhere`.
- **Expect any language and emoji.** The text is Unicode, in the language of the guest. `language` holds its language tag when Runnr.ai knows it.

A message a guest sends through your app has at most 3,200 characters.

## A link

There is no field for links. A link is a URL in the text:

```json
{
  "id": "3e4f5a6b-7c8d-4e9f-a0b1-c2d3e4f5a6b7",
  "direction": "outbound",
  "sender": "assistant",
  "content": "Breakfast is served daily from 07:00 to 10:30 in the restaurant on the ground floor.\n\nYou can book a table at https://example.com/restaurant.",
  "attachments": [],
  "in_reply_to_message_id": "9d2c7b1a-4e5f-4a6b-8c7d-0e1f2a3b4c5d",
  "created_at": "2026-12-01T09:41:19.502Z"
}
```

Find the URLs in the text and show each as a link:

- **Link what starts with `http://`, `https://` or `www.`** and nothing else, so text can never become a `javascript:` link.
- **Leave the punctuation after a URL out of the link.** The answer above ends with `…/restaurant.`: the full stop ends the sentence, not the URL. Assistants often end a sentence with a link.
- **Open the link outside the chat**: in a new tab on the web (`target="_blank"` with `rel="noopener noreferrer"`), in the browser from an app.
- **Don't change the URL.** Show it and open it exactly as it is in the text.

[`public/linkify.js`](public/linkify.js) does this in 30 lines, with tests in [`test/linkify.test.js`](test/linkify.test.js). On iOS and Android the platform's own link detection does it too (`NSDataDetector`, `Linkify`).

There is no link preview in the API. If you want a card with a title and picture, make it from the URL yourself.

## A photo

```json
{
  "id": "5a6b7c8d-9e0f-4a1b-b2c3-d4e5f6a7b8c9",
  "direction": "inbound",
  "sender": "guest",
  "content": "The tap in room 204 is dripping, see the photo.",
  "attachments": [
    {
      "file_id": "5e0c2b9a-7d41-4f3e-9c8b-1a2d3e4f5a6b",
      "type": "image",
      "mime_type": "image/jpeg",
      "filename": "tap.jpg",
      "url": "https://storage.googleapis.com/runnr-accommodation-chat-uploads/…?X-Goog-Expires=3600&X-Goog-Signature=…",
      "url_expires_at": "2026-12-01T10:52:40.310Z"
    }
  ],
  "created_at": "2026-12-01T09:52:40.310Z"
}
```

Show an attachment of `type` `image` as a picture, with `url` as its source. The URL needs no API key, so the guest's browser or app loads the picture directly. Show the picture above the text, and open it full size when the guest taps it.

Sent without text, the same message has `"content": ""`.

## A PDF or another file

```json
{
  "id": "6b7c8d9e-0f1a-4b2c-83d4-e5f6a7b8c9d0",
  "direction": "inbound",
  "sender": "guest",
  "content": "",
  "attachments": [
    {
      "file_id": "8a1b2c3d-4e5f-4a6b-9c7d-8e9f0a1b2c3d",
      "type": "document",
      "mime_type": "application/pdf",
      "filename": "passport.pdf",
      "url": "https://storage.googleapis.com/runnr-accommodation-chat-uploads/…?X-Goog-Expires=3600&X-Goog-Signature=…",
      "url_expires_at": "2026-12-01T10:55:03.040Z"
    }
  ],
  "created_at": "2026-12-01T09:55:03.040Z"
}
```

Show an attachment of `type` `document` as a file the guest can open: an icon, the `filename`, and a link to `url`. `filename` can be `null`: show a general name then, such as "File".

## Every kind of attachment

| Field | What it holds |
| --- | --- |
| `type` | `image`, `document`, `video` or `audio`. More can be added, so show a type you don't know as a file to open. |
| `mime_type` | The media type, such as `image/jpeg` or `application/pdf`. `application/octet-stream` when it isn't known. |
| `filename` | The name of the file, or `null`. |
| `url` | Where the file is. It needs no API key. `null` for a file you can't get, see below. |
| `url_expires_at` | When `url` stops working, or `null` when it keeps working. |
| `file_id` | The ID `upload_file` gave the file, for a file a guest uploaded. Otherwise `null`. |

What a guest sends through your app is always a JPEG, PNG or WebP image (`image`) or a PDF (`document`). `video` and `audio` come in on other channels, such as WhatsApp.

Three things to handle:

**The URL of a file a guest uploaded expires.** It is a signed URL that works for an hour from the moment you got the message, and `url_expires_at` says until when. A guest who leaves the chat open, or opens it again tomorrow, needs a new one: get the message again with `get_message` or `list_messages`, and its attachments have fresh URLs. So don't store these URLs in your database, and don't expect the URL in a webhook event to still work when you handle the event late.

The sample solves it once, on the server: every attachment gets an address of the sample server itself, which reads the message again and redirects to the URL of that moment (`redirectToAttachment` in [`server.js`](server.js)). Pictures load from `url` directly and fall back to that address when the URL has expired. Files open through it.

**A file the accommodation sent keeps working.** It has a `url` without an end, so `url_expires_at` and `file_id` are `null`:

```json
{
  "direction": "outbound",
  "sender": "staff",
  "content": "Our colleague comes by at 14:00. The form to fill in is attached.",
  "attachments": [
    {
      "file_id": null,
      "type": "document",
      "mime_type": "application/pdf",
      "filename": "maintenance-form.pdf",
      "url": "https://storage.googleapis.com/…/maintenance-form.pdf",
      "url_expires_at": null
    }
  ]
}
```

**Some files have no URL.** A photo or voice message a guest sent on WhatsApp stays with WhatsApp: the attachment tells you there was a file and of what type, with `"url": null`. Show that there was one, such as "Photo", without a link. In a chat of only your app's messages you won't meet these, see "Which messages to show".

```json
{
  "channel": "whatsapp",
  "content": "Is this the right entrance?",
  "attachments": [
    { "file_id": null, "type": "image", "mime_type": "image/jpeg", "filename": null, "url": null, "url_expires_at": null }
  ]
}
```

## Who wrote it

Two fields say whose message it is:

| `direction` | `sender` | Who | Where it goes |
| --- | --- | --- | --- |
| `inbound` | `guest` | The guest | On the guest's side |
| `outbound` | `assistant` | The AI assistant of the accommodation | On the other side, marked as AI |
| `outbound` | `staff` | A staff member of the accommodation | On the other side |
| `outbound` | `automation` | A message the accommodation sends at a set moment of the stay, such as before arrival | On the other side |

Use `direction` for the side of the chat a message goes on, and `sender` for the name above or under it. More senders can be added: give an outbound message with a sender you don't know the neutral name of the accommodation.

Tell the guest when they talk to AI. Runnr.ai does this itself as well: the assistant's first answer in a chat comes after a short message such as "You are chatting with the AI assistant of The Harbour House." It is a message like any other, with `sender` `assistant`. Show it.

An answer of the assistant has the guest message it answers in `in_reply_to_message_id`. You don't need it to show a chat.

## Which messages to show

`list_messages` with a `stay_id` returns every message between the guest and the accommodation during that stay, on every channel: also the WhatsApp messages, emails and messages on Booking.com. Decide what belongs in your chat:

- **`channel`**: the chat of your app is the channel `guest_portal`. The sample shows only those (`isShownInChat` in [`server.js`](server.js)). You can show the other channels too, as the Runnr.ai guest portal does, but then expect attachments without a URL and long emails.
- **`status`**: an outbound message is `pending` for a moment and then `sent`. Show both. Leave out `failed` and `skipped`: those never reached the guest. An inbound message is always `received`.

Some fields are for the staff of the accommodation, not for the guest: `translation` (the text in the staff's language), `is_unread` and `read_at` (whether staff read it) and `sent_by_user_id`. Keep them on your server.

## Order, and the same message twice

- **Order by `created_at`.** `list_messages` returns the newest first, so turn a page around before you show it. The `created_at` of an outbound message moves to the moment it is sent, so order again when a message you have changes.
- **Keep messages by `id`.** You will get a message more than once: from `send_message_as_person` and again from `list_messages`, from `message.created` and again from `message.updated`, or from a webhook event that is delivered twice. Replace the message you have with the one you get, and never add one without checking its `id`.
- **Page through a long chat.** `list_messages` returns at most 100 messages. While `has_more` is `true`, call again with `cursor` set to `next_cursor`.

## While the guest waits for an answer

The API has no "is typing" signal. What you can know:

- **The assistant answers**, usually within seconds. Show that an answer is on its way after the guest sent a message, until the next outbound message arrives. Stop after a minute or so, in case no answer comes.
- **Staff handle the chat themselves.** Then the guest's message waits for a person, and an answer can take a while. You can tell from the message `send_message_as_person` returns: it has `"is_unread": true`, because it waits for a staff member to read it. Tell the guest their message is with the staff, instead of showing dots.

In the sample this is `expectAnswer` in [`public/chat.js`](public/chat.js).

## What a guest can send

| | |
| --- | --- |
| Text | At most 3,200 characters. |
| Files | JPEG, PNG and WebP images and PDF files, at most 10 MB each and 5 in one message. Runnr.ai reads the type from the file itself, not from its name. |
| A message | Text, files, or both. Not empty. |

An iPhone takes photos as HEIC, which isn't accepted. A file input that accepts only `image/jpeg,image/png,image/webp,application/pdf` makes iOS convert a photo to JPEG when the guest picks it. In an app, convert it yourself before the upload.

When the guest sends something else, the API answers with a `400` and a `code` such as `unsupported_file_type` or `file_too_large`. Show your own text for the code: the `message` of an error is written for a developer. All codes are in the [guest chats guide](https://docs.runnr.ai/api/guest-chats/#errors).
