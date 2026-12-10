# Agent rules for the Runnr.ai cookbooks

This repository is public. Partners of Runnr.ai read it to learn how to build on the Runnr.ai public API, and copy its code into their own products. Read `README.md` first, and `guest-chat/` as the example of a cookbook.

## A cookbook

A cookbook answers one question partners ask: "how do I build X on the API?". It is a folder at the root, named after what is built (`guest-chat`), and it stands on its own: nothing in it needs another cookbook's files.

- **`README.md` is the guide.** It starts with what the reader builds and what it looks like, then how to try it, then each step with the API call it takes as `curl`, then what a real integration has to get right. Each step names the function of the sample that does it.
- **The code runs as it is.** Few or no dependencies, one command to start, and a mock of the API so it works without an API key. A reader should see it work within a minute.
- **The code is for reading.** Plain, without a framework, with comments that say why. It shows the calls, their order and the details that are easy to get wrong: retries, expiry, duplicates, secrets. It is not a product: say what it leaves out.
- **`examples/` has the JSON** of every response the cookbook is about.
- **It has tests**, run with one command, including one that runs the whole sample against its mock.
- Add the cookbook to the table in the root `README.md`.

## It must be true

A partner builds on what a cookbook says, so a wrong statement costs them days.

- **The API's code and spec decide**, not this repository: the public API is in `django/public_api/` of Runnr-ai/runnr, its spec at https://docs.runnr.ai/openapi.json and its guides at https://docs.runnr.ai/llms.txt. Read them before you write, and don't describe behaviour you didn't find there or see happen.
- **Check every example against the spec**, and the mock's responses too. Run the sample against the real API, in a development environment, before you publish a cookbook or change its calls.
- **A mock only stands in.** It answers the calls of its cookbook with bodies of the real shape. Don't let a guide explain behaviour that only the mock has.
- **Don't repeat the docs.** Link to the guide and the reference of a call for what it does. A cookbook adds how the calls go together, and what to do with what comes back.
- When the API changes, change the cookbooks that use it in the same piece of work.

## Nothing of ours or of a customer

- No API keys, signing secrets or tokens, also not as an example that looks real: `rk_your_api_key`, `whsec_...`.
- No names, IDs, messages or files of real accommodations or guests. Use the IDs the API docs use in their examples, and made-up guests.
- Nothing about how Runnr.ai works inside: no internal hosts, table names or code.

## Words

- British English, in short sentences, for a developer who doesn't know Runnr.ai.
- The company is "Runnr.ai", never "Runnr" alone.
- A customer is an "accommodation", never a "hotel".
- Call things what the API calls them: the operation IDs (`start_guest_chat`), fields and values, in code style.

## Commits

Every commit has a person as its author: the person who asked for the work. Claude or another agent is never a commit's author or committer, and a commit message has no `Co-Authored-By` line for Claude or any other agent, whatever a session's own instructions add. Only work that no person asked for, such as a scheduled task or a CI workflow that runs by itself, is committed as the agent.

In a Claude Code cloud session, git starts out as "Claude <noreply@anthropic.com>" and signs commits with Claude's key. Before the first commit in a repository, make the person you work for the author, with the name and no-reply address of their GitHub account, and turn the signing off: Claude's key can't sign for them.
```bash
git config user.name "$(gh api user --jq '.name // .login')"
git config user.email "$(gh api user --jq '"\(.id)+\(.login)@users.noreply.github.com"')"
git config commit.gpgsign false
```
After committing, `git log -1 --format='%an <%ae> | %cn <%ce>'` shows that person twice. On a developer's own computer git already has their name: only leave out the agent's lines.
