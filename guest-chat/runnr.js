// A small client for the calls of the Runnr.ai public API that a guest chat needs.
// Reference: https://docs.runnr.ai/api/reference/

export class RunnrError extends Error {
  constructor(status, error = {}) {
    super(error.message || `The Runnr.ai API answered ${status}`);
    this.status = status;
    this.code = error.code ?? null; // Stable: branch on this, never on the message.
    this.param = error.param ?? null;
    this.requestId = error.request_id ?? null; // Log it, and send it to Runnr.ai when you ask about an error.
  }
}

const MAX_RATE_LIMIT_RETRIES = 3;

export function createClient({ apiKey, baseUrl = "https://app.runnr.ai" }) {
  async function request(method, path, { query, json, form } = {}) {
    const url = new URL(`/api/v1${path}`, baseUrl);
    for (const [name, value] of Object.entries(query ?? {})) {
      if (value !== undefined && value !== null) url.searchParams.set(name, value);
    }
    const headers = { Authorization: `Bearer ${apiKey}` };
    if (json) headers["Content-Type"] = "application/json";
    for (let attempt = 0; ; attempt++) {
      // fetch sets the multipart Content-Type, with its boundary, for a FormData body.
      const response = await fetch(url, { method, headers, body: json ? JSON.stringify(json) : form });
      if (response.status === 429 && attempt < MAX_RATE_LIMIT_RETRIES) {
        const seconds = Number(response.headers.get("Retry-After")) || 1;
        await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
        continue;
      }
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new RunnrError(response.status, body.error);
      return body;
    }
  }

  return {
    // POST /guest_chats: the person and stay a guest chats on.
    startGuestChat: (chat) => request("POST", "/guest_chats", { json: chat }),

    // POST /person_messages: a message the guest wrote. Retry with the same client_message_id.
    sendMessageAsPerson: (message) => request("POST", "/person_messages", { json: message }),

    // POST /files: a photo or PDF the guest sends with their next message.
    uploadFile({ stayId, personId, file, filename }) {
      const form = new FormData();
      form.set("stay_id", stayId);
      form.set("person_id", personId);
      form.set("file", file, filename);
      return request("POST", "/files", { form });
    },

    // GET /messages/{id}: one message as it is now, with attachment URLs that work for another hour.
    getMessage: (messageId) => request("GET", `/messages/${messageId}`),

    // GET /messages: the messages of a stay from `createdAfter` on, oldest first. The API returns pages of at most
    // 100 messages, newest first, and includes the message created at `createdAfter` itself.
    async listMessages(stayId, { createdAfter } = {}) {
      const messages = [];
      let cursor;
      do {
        const page = await request("GET", "/messages", {
          query: { stay_id: stayId, created_after: createdAfter, cursor },
        });
        messages.push(...page.data);
        cursor = page.has_more ? page.next_cursor : undefined;
      } while (cursor);
      return messages.reverse();
    },
  };
}
