# Runnr.ai cookbooks

Working examples of what you can build on the [Runnr.ai API](https://docs.runnr.ai/api/). Each cookbook takes one thing partners ask how to build, explains it step by step, and comes with code that runs: read it, copy from it or fork it.

| Cookbook | What you build | Code |
| --- | --- | --- |
| [Guest chat in your own app](guest-chat/) | A chat between the guests of your app and their accommodation, answered by the accommodation's AI assistant or its staff: sending text, photos and PDFs, getting the answers, and showing every kind of message | Node.js, plain JavaScript |

More cookbooks follow. Is there something you want to build and can't find here? Tell your contact at Runnr.ai.

## How a cookbook works

Every cookbook is a folder that stands on its own:

- **`README.md`** is the guide: what you build, how it works, and each step with the API call it takes.
- **The code runs as it is**, with as few dependencies as possible, and without an API key: a mock of the API comes with it, so you see it work before you have access to an accommodation.
- **`examples/`** has the JSON the API returns, to read and to test with.

The guides explain the calls with `curl`, so they are of use whatever language you write in. The code is there to show the order of things and the details that are easy to get wrong.

## Before you start

- **The API docs** are at [docs.runnr.ai/api](https://docs.runnr.ai/api/): the guides, the [reference](https://docs.runnr.ai/api/reference/) of every endpoint, and the [OpenAPI spec](https://docs.runnr.ai/openapi.json). A cookbook shows how to put the calls together. The docs say what each call does.
- **An API key** comes from **Settings → API keys** in [app.runnr.ai](https://app.runnr.ai): see [Getting an API key](https://docs.runnr.ai/api/api-keys/). Each cookbook says which permissions it needs.
- **Building with an AI assistant?** Give it the cookbook's folder, and [docs.runnr.ai/llms.txt](https://docs.runnr.ai/llms.txt), which lists every page of the docs as Markdown.

## Example code

The code here is example code. It is provided as it is, to learn from and to build on, and Runnr.ai does not support it as a product: test what you take from it, and make it fit for production yourself. Each cookbook says what its sample leaves out.

## Licence

The code is under the [MIT licence](LICENSE): use it in your own product, changed or not, closed source or open.

- **The licence covers the code only.** It gives no right to the Runnr.ai name and logo.
- **The licence covers this repository, not the API.** Your use of the Runnr.ai API stays governed by the terms you have with Runnr.ai for the API.
