# Guest chat in your own app

Let the guests of your app chat with their accommodation, inside your app. The accommodation's AI assistant answers, or its staff when they take over, and staff see the chat in their Runnr.ai inbox like every other conversation.

This cookbook shows how to build that on the [Runnr.ai API](https://docs.runnr.ai/api/), with a working chat you can run, read and copy from.

<img src="screenshot.png" alt="The sample chat: a guest asks about breakfast, the AI assistant answers with a link and a PDF, the guest sends a photo" width="360">

- **[Try it](#try-it)**: run the sample on your computer in a minute, without an API key.
- **[How it works](#how-it-works)**: the five API calls of a chat, step by step.
- **[What a message looks like, and how to show it](messages.md)**: text, links, photos and files, with the JSON of each.
- **[Before you go live](#before-you-go-live)**: what a real integration has to get right.

## Two ways to add the chat

| | Load our chat | Build your own chat |
| --- | --- | --- |
| What the guest sees | The chat of the Runnr.ai guest portal, in an iframe or web view | Your own chat, in the look of your app |
| What you build | One API call, and a frame to load a URL in | The chat screen, and a server that passes messages on |
| Messages, files, live answers | Done for you | You show them: this cookbook |

**Load our chat** when you want a chat today: call [`start_guest_chat`](https://docs.runnr.ai/api/reference/operations/start_guest_chat/) and load `person.embedded_chat_url` in an iframe. [`public/embedded.html`](public/embedded.html) is all of it.

**Build your own chat** when the chat has to look and feel like the rest of your app, or runs in a native app. The rest of this cookbook is about this way.

## Try it

You need [Node.js](https://nodejs.org) 22 or newer. The sample has no dependencies, so there is nothing to install.

```bash
git clone https://github.com/runnr-ai/cookbooks.git
```

```bash
cd cookbooks/guest-chat
```

Start the mock API in one terminal. It stands in for Runnr.ai and plays the accommodation:

```bash
npm run mock
```

Start the sample in another:

```bash
npm start
```

Open http://localhost:3000 and write a message. The mock answers every message. Write "menu" for an answer with a PDF, "map" for one with a photo, and "person" to have staff take over. Send a photo or a PDF with the **+** button.

To see the chat with a real accommodation, see [Run it with your API key](#run-it-with-your-api-key).

## How it works

The guest's browser or app never talks to the Runnr.ai API. Your server does, with your API key, for the guest it knows is logged in:

```mermaid
sequenceDiagram
    participant G as Guest's browser or app
    participant S as Your server
    participant R as Runnr.ai API

    G->>S: Open the chat
    S->>R: start_guest_chat
    R-->>S: person.id and stay.id
    S->>R: list_messages
    R-->>S: The messages so far
    S-->>G: The chat

    G->>S: "What time is breakfast?"
    S->>R: send_message_as_person
    R-->>S: The message
    S-->>G: Sent

    Note over R: The assistant or staff answer
    R->>S: Webhook: message.created
    S-->>G: The answer
```

A chat takes five calls:

| Step | Call | When |
| --- | --- | --- |
| 1 | [`start_guest_chat`](https://docs.runnr.ai/api/reference/operations/start_guest_chat/) | The guest opens the chat. Gives you the `person.id` and `stay.id` every other call takes. |
| 2 | [`send_message_as_person`](https://docs.runnr.ai/api/reference/operations/send_message_as_person/) | The guest sends a message. |
| 3 | [`upload_file`](https://docs.runnr.ai/api/reference/operations/upload_file/) | The guest adds a photo or PDF, before step 2. |
| 4 | [`list_messages`](https://docs.runnr.ai/api/reference/operations/list_messages/) | You show the chat so far, and look for new answers. |
| 5 | [`get_message`](https://docs.runnr.ai/api/reference/operations/get_message/) | A webhook told you a message is new or changed, or a file's URL has expired. |

The [guest chats guide](https://docs.runnr.ai/api/guest-chats/) of the API docs describes each call. Below is what to do with them. Every step names where it is in the sample.

### 1. Start the chat

Call `start_guest_chat` when the guest opens the chat, with the accommodation and what you know of the guest:

```bash
curl https://app.runnr.ai/api/v1/guest_chats \
  -H "Authorization: Bearer rk_your_api_key" \
  -H "Content-Type: application/json" \
  -d '{
    "accommodation_id": "c7214abc-9ba5-464b-95f2-24bc91fb0fb5",
    "pms_stay_id": "S-55120",
    "pms_person_id": "G-88213",
    "first_name": "Anna",
    "language": "nl"
  }'
```

The response ([`examples/guest-chat.json`](examples/guest-chat.json)) has the `person` who chats and the `stay` the chat belongs to. Store `person.id` and `stay.id` with the guest, on your server.

- **Send the PMS IDs when you have them.** With `pms_stay_id` and `pms_person_id`, the chat belongs to the guest's booking: staff see who they talk to, and calling again returns the same chat. It also works before Runnr.ai got the stay from the PMS.
- **Without PMS IDs the guest is anonymous**, and every call starts a new chat. Call it once for a guest and store the IDs, or the guest loses their conversation each time they open the chat.
- **`language` is the language the assistant answers in.** Send the language of your app for this guest.

In the sample: `startChat` in [`server.js`](server.js).

### 2. Send what the guest writes

```bash
curl https://app.runnr.ai/api/v1/person_messages \
  -H "Authorization: Bearer rk_your_api_key" \
  -H "Content-Type: application/json" \
  -d '{
    "stay_id": "7a1e3c5f-0b9d-4f0e-a752-0b9f6c1e52a7",
    "person_id": "2b7f0c1e-93a4-4d55-8f0e-6a1c2d3e4f5a",
    "text": "What time is breakfast?",
    "client_message_id": "0f8e2a3b-6c1d-4e5f-9a7b-3c2d1e0f9a8b"
  }'
```

The response is the message as Runnr.ai stored it ([`examples/message-text.json`](examples/message-text.json)), not the answer. The answer is a message of its own that arrives later: see step 4.

`client_message_id` is a UUID you make for the message, in the guest's browser or app, at the moment they press send. When sending fails or times out, send again with the same UUID: a message that did arrive the first time is returned, not added twice. That makes "Try again" safe on a phone with a bad connection.

Show the guest's message at once, as "Sending…", and don't wait for the response.

In the sample: `sendMessage` in [`server.js`](server.js) and `send` in [`public/chat.js`](public/chat.js).

### 3. Send photos and PDFs

Upload each file first, as `multipart/form-data`:

```bash
curl https://app.runnr.ai/api/v1/files \
  -H "Authorization: Bearer rk_your_api_key" \
  -F stay_id=7a1e3c5f-0b9d-4f0e-a752-0b9f6c1e52a7 \
  -F person_id=2b7f0c1e-93a4-4d55-8f0e-6a1c2d3e4f5a \
  -F file=@tap.jpg
```

The response ([`examples/file.json`](examples/file.json)) has the `id` of the file. Send it in `file_ids` of the message, with or without `text`:

```json
{
  "stay_id": "7a1e3c5f-0b9d-4f0e-a752-0b9f6c1e52a7",
  "person_id": "2b7f0c1e-93a4-4d55-8f0e-6a1c2d3e4f5a",
  "text": "The tap in room 204 is dripping, see the photo.",
  "file_ids": ["5e0c2b9a-7d41-4f3e-9c8b-1a2d3e4f5a6b"],
  "client_message_id": "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d"
}
```

A file is a JPEG, PNG or WebP image or a PDF of at most 10 MB, and a message carries at most 5. When the message fails after the uploads worked, retry the message with the same `file_ids`: don't upload again.

In the sample: `uploadFile` in [`server.js`](server.js).

### 4. Get the answers

An answer is a new message of the stay. There are two ways to learn about it.

**A webhook, for production.** Runnr.ai calls your server when a message is created or changes. Add a webhook to your API key for the events `message.created` and `message.updated` (see [Webhooks](https://docs.runnr.ai/api/webhooks/)). An event ([`examples/webhook-message-created.json`](examples/webhook-message-created.json)) holds the whole message, but can arrive twice, late or out of order. So take from it which message changed, read that message with `get_message`, and pass it on to the guest when they have the chat open.

You get the events of every accommodation your API key reaches, and of every channel: also of guests who never opened your app. Skip what isn't a chat of yours.

In the sample: `receiveWebhook` in [`server.js`](server.js), and the signature check in [`webhooks.js`](webhooks.js).

**Polling, to start with.** While the guest has the chat open, ask for new messages every few seconds:

```bash
curl "https://app.runnr.ai/api/v1/messages?stay_id=7a1e3c5f-0b9d-4f0e-a752-0b9f6c1e52a7&created_after=2026-12-01T09:41:12.118Z" \
  -H "Authorization: Bearer rk_your_api_key"
```

`created_after` is the `created_at` of the newest message you have. The response includes that message again, so skip the IDs you already show.

Polling needs no public URL, which makes it the easy way to develop. It doesn't scale: an API key may make 250 requests per minute, over all calls together. One open chat polled every 3 seconds is 20 of them, so a dozen guests chatting at once use up the limit.

In the sample: `poll` in [`server.js`](server.js). The sample polls until you give it a webhook secret.

**From your server to the guest.** Either way the new message is on your server, and has to reach the guest's screen. The sample keeps one connection open per browser ([server-sent events](https://developer.mozilla.org/docs/Web/API/Server-sent_events)) and sends first the chat so far and then every new message over it. A WebSocket or a push notification of your app does the same job.

### 5. Show the messages

Every message has the same shape: text in `content`, files in `attachments`. **[What a message looks like, and how to show it](messages.md)** has the JSON of each kind (text, a link, a photo, a PDF), what to do with it, and what to leave out of the chat.

In the sample: `renderMessage` in [`public/chat.js`](public/chat.js).

## What is in this folder

| File | What it is | Copy it when |
| --- | --- | --- |
| [`server.js`](server.js) | The sample server: the five steps, a guest's session, polling and the webhook | You want the whole flow to start from |
| [`runnr.js`](runnr.js) | A small API client: the five calls, errors, waiting after a `429` | You call the API from Node.js |
| [`webhooks.js`](webhooks.js) | The signature check of a webhook delivery | You receive webhooks without a library |
| [`public/chat.js`](public/chat.js) | The chat in the browser: showing messages, sending, retrying | You build a chat for the web |
| [`public/linkify.js`](public/linkify.js) | Finds the URLs in a text | You show message text anywhere |
| [`public/embedded.html`](public/embedded.html) | Our chat in an iframe | You load our chat instead |
| [`examples/`](examples/) | The response of every call and of every kind of message, checked against the API's spec | You write tests or types |
| [`mock/mock-runnr.js`](mock/mock-runnr.js) | The mock API | You want to develop or demo without an accommodation |
| [`test/`](test/) | Tests of the above: `npm test` | |

The sample is plain JavaScript without a framework, so it reads the same whatever you build with. Your server can be in any language: the calls are the `curl` commands above.

## Run it with your API key

1. **Get an API key** under **Settings → API keys** in [app.runnr.ai](https://app.runnr.ai) (see [Getting an API key](https://docs.runnr.ai/api/api-keys/)). It needs a role with the permissions `conversations:write`, `conversations:read` and `stays:read` on the accommodation.
2. **Check that the accommodation has its guest portal and the chat in it turned on.** Otherwise the calls answer `409 chat_unavailable`.
3. **Find the ID of the accommodation** with [`list_accommodations`](https://docs.runnr.ai/api/reference/operations/list_accommodations/):

   ```bash
   curl https://app.runnr.ai/api/v1/accommodations -H "Authorization: Bearer rk_your_api_key"
   ```

4. **Copy `.env.example` to `.env`** and fill in `RUNNR_API_KEY` and `RUNNR_ACCOMMODATION_ID`.
5. **Start the sample** with `npm start` and open http://localhost:3000.

What you write now arrives in the inbox of the accommodation in Runnr.ai, and its assistant answers. Use an accommodation you may test with.

### With a webhook

A webhook needs a URL that Runnr.ai can reach, with `https://`. On your own computer, a tunnel such as [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/) or [ngrok](https://ngrok.com) gives you one for `http://localhost:3000`.

1. Open your API key under **Settings → API keys**, then **Webhooks → Add webhook**.
2. Enter `https://<your tunnel>/webhooks/runnr` and select `message.created` and `message.updated`.
3. Copy the signing secret into `.env` as `RUNNR_WEBHOOK_SECRET` and start the sample again. It says "New messages: from the webhook" and stops polling.

To try webhooks without an accommodation, the mock sends them too: the first lines of [`mock/mock-runnr.js`](mock/mock-runnr.js) say how.

## Before you go live

- **The API key stays on your server.** Never put it in a web page or an app: whoever has it reads every conversation the key reaches.
- **Your server decides whose chat it is.** Store `stay.id` and `person.id` with your own guest, and look them up from the guest's login. Don't take them from the browser or app: with another guest's IDs, a guest would read another guest's chat.
- **The portal links are secrets.** `guest_portal_url` and `embedded_chat_url` sign in whoever opens them. Give them to that guest only, and keep them out of logs and analytics.
- **Use a webhook**, and check its signature. Answer a delivery within 10 seconds, with a `2xx`, before you do the work.
- **Retry with the same `client_message_id`**, and after a `429` wait the seconds of its `Retry-After` header.
- **Don't store attachment URLs.** Those of files a guest uploaded work for an hour. Read the message again for a new one.
- **Show your own text for an error.** Pick it by the `code` of the error ([`examples/error.json`](examples/error.json)). The `message` is for you, and so is `request_id`: log it, and send it along when you ask Runnr.ai about a request. For `chat_unavailable`, hide the chat or say it isn't available.
- **Expect more than you know.** New fields, senders, attachment types and event types can be added at any time: ignore a field you don't know, and give a value you don't know a neutral look. See [Versioning and stability](https://docs.runnr.ai/api/versioning/).
- **These calls are in beta.** They can still change in ways that need a change on your side.
- **Take this sample apart.** It keeps chats in memory, has no login and runs as one process. It shows the calls and their order, and is not a server to put online as it is.

## Questions

Ask your contact at Runnr.ai. For something wrong or unclear in this cookbook, a pull request is welcome.
