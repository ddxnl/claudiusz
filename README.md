# Forms Solver

[Polski](README.pl.md)

A Chromium extension (Manifest V3) that answers Google Forms questions with Claude. Open a form, and every question is solved in the background. Text fields fill when you click them, and choice questions get selected when you hover the right option.

Built for Chromium browsers. The helper installer knows Chrome, Chromium, Helium, Brave and Edge. The popup is available in English, Polish, Spanish, German, French, Brazilian Portuguese and Simplified Chinese, following your browser language.

## Features

- **All common question types**: short and long text, date, time, multiple choice, checkboxes, dropdowns, linear scales and grids.
- **Quiet by design**: no UI is injected into the form. A text field is filled when you click it. A choice is selected when you hover the correct option. Wrong options are ignored and nothing is ever deselected.
- **Images included**: pictures in questions and options are sent to the model.
- **Answers are checked on the web**: when the model is unsure, it searches. Homework and answer sites (Brainly, Quizlet, Chegg and similar) and social media are blocked. An answer counts as verified only when one authoritative source or two independent domains back it. This is enforced in code, not only in the prompt.
- **Several answer sources**: your own Anthropic API key, your Claude subscription through the local Claude Code CLI (no API key needed), or Google AI Studio (Gemini), or any OpenAI-compatible server you add to the list, such as OpenRouter, Ollama or LM Studio. Web verification works with the two Anthropic sources only. The others answer from the model's own knowledge and every factual answer stays marked "unverified".
- **Custom style**: add your own instructions for the answer style.
- **Local only**: your key and logs stay in `chrome.storage.local`. There is no server of ours between you and the model. The one other request is a plain download of the public [model list](#model-list).
- **Fresh model list**: the answer sources and models in the popup are refreshed from a public JSON file every time the browser starts.

## Ethical use

Forms Solver is about learning, experimenting and building with AI. It is **not** a tool for cheating.

Please do not use it to:

- solve tests, quizzes, exams or any graded task when your teacher or school has not allowed outside help or AI,
- hand in AI-generated answers as your own work when the rules say the work must be yours,
- fill in forms or surveys for other people, or on forms you are not allowed to share with a third party.

Good ways to use it:

- practise on your own forms and mock tests: answer first, then compare with the model and read why an answer differs,
- check your work after you have done it yourself,
- test and develop the extension on forms you own, such as a test form,
- explore how AI handles different question types and where it gets things wrong. It does get things wrong, so always verify an answer before you trust it.

Ground rules:

- Follow the rules of your school, your teacher and the exam on using AI. If you are not sure, ask your teacher first.
- A grade you did not earn does not mean you know the material. Cheating hurts you most.
- You are responsible for how you use this software. The authors do not support use that breaks the rules of your school or of the form's owner. The software is provided as is (see [License](#license)).

## Install

You need Node.js and npm.

```sh
git clone https://github.com/DanielSzewczuk/claudiusz.git
cd claudiusz
npm install
npm run build        # bundles src/ into extension/
```

Then load it in your browser:

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the `extension/` folder.
3. Open the extension popup and choose an answer source (see below).
4. Open a Google Form. Questions are solved as soon as the page loads.

### Answer source: API key

Choose **API key** in the popup and paste your [Anthropic API key](https://console.anthropic.com/). Usage is billed to your API account.

### Answer source: Claude subscription

Answers can come from your Claude plan instead of paid API usage. The extension never touches your login tokens. It talks over Native Messaging to a small local helper (`host/`) that runs the official `claude -p` on your machine.

1. Install [Claude Code](https://claude.com/claude-code) and log in (run `claude`, then `/login`).
2. Choose **Subscription (Claude Code)** in the popup. If the helper is missing, the popup shows a one-line command. Paste it into a terminal:
   ```sh
   curl -fsSL https://raw.githubusercontent.com/ddxnl/claudiusz/main/scripts/install.sh | sh
   ```
   From a clone, `npm run install-host` does the same. It registers the helper in every detected Chromium browser (Chrome, Chromium, Helium, Brave, Edge on macOS and Linux). Remove it with `npm run install-host -- --uninstall`.
3. Reload the extension and reopen the popup. It shows whether the helper and login work.

Notes:

- The extension id is pinned by the `key` in `manifest.json`, so the helper registration does not depend on where the `extension/` folder lives.
- Windows: the installer does not write the registry entry yet. Add it by hand: `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.formssolver.host` should point to the helper manifest file.
- Your plan limits apply (5-hour and weekly windows). When they run out, questions are not sent and the popup shows when the limit resets. You can switch to an API key meanwhile.
- You run your own official Claude Code on your own computer. The terms of your Anthropic plan still apply.

## Usage

| Action | How |
| --- | --- |
| Turn solving on/off | Popup checkbox "Automatic solving", or `Alt+Shift+G` |
| Pick model and effort | Popup (Sonnet 5.5 default, Opus 5.5; low / medium / high) |
| Change answer style | Popup, "Custom instructions" |
| Clear cached answers | Popup, "Clear answer cache" |

## Model list

The answer sources and models in the popup come from [`public/models.json`](public/models.json). The extension downloads it from GitHub Pages (`https://ddxnl.github.io/claudiusz/models.json`, set in `src/remote-config.js`) each time the browser starts, and after install or reload. A copy is bundled in the extension, and the last good download is kept, so the popup works offline or when the download fails.

Built-in providers are `api` (Anthropic), `subscription` (Claude Code), and `aistudio` (Google AI Studio, using a key created there). The file picks their models. Their addresses are fixed in the extension (`VENDORS` in `src/remote-config.js`), so the file cannot redirect them. Any other provider is a custom one and needs everything spelled out:

```json
{
  "id": "school",
  "protocol": "openai",
  "label": "School gateway",
  "baseUrl": "https://llm.school.example/v1",
  "models": [{ "id": "llama3.1:8b", "label": "Llama 3.1 8B", "default": true }]
}
```

- `protocol: "openai"` means the Chat Completions API (`POST {baseUrl}/chat/completions` with function calling; images need vision support). Plain `http` is accepted only for `localhost` and `127.0.0.1`, so a local Ollama or LM Studio works.
- The first time you pick a provider other than Anthropic, the popup shows where your key, the question text and images will go, with a button that asks Chrome for access to that one address. Nothing is sent before you allow it.
- Your API key is saved together with the address it was entered for. If the list later moves the provider to another address, the key is not used until you enter it again.
- A model can be marked `"reasoning": true`. Only then the effort setting is sent to it (and shown in the popup).
- Model ids may contain letters, digits and `. _ : / @ -`, and cannot start with a dash. Labels are short plain text. Anything that does not fit these rules is skipped, so the file cannot add code or change built-in addresses.
- If the model you picked disappears from the list, the list's default is used instead.
- The request is a plain GET without cookies, referrer or any information about you or your forms. GitHub sees the usual connection data (IP address).
- To publish a change, edit `public/models.json` and let GitHub Pages publish the `public/` folder. `npm test` checks that the file is valid.

## Security and privacy

- The helper runs the CLI with only the WebSearch and WebFetch tools: no shell, no files, no MCP servers, no user settings. At most 2 runs in parallel, 3 minutes per question.
- `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` are removed from the CLI environment so nothing is billed to an API account by accident.
- Domain blocking in the CLI works through the prompt, rejection of such sources during verification, and a `WebFetch` deny rule for exact hosts. Search hits from those sites never count as confirmation.
- Question text and images are sent to the provider you picked (Anthropic through the API or the CLI, Google AI Studio, or your custom server) to get an answer. Do not use the extension on forms you are not allowed to share with a third party.
- `npm run osv` checks every dependency against [osv.dev](https://osv.dev).

## Developer mode

Open the extension's details page (`chrome://extensions` or `helium://extensions`, then **Details**, then **Extension options**). Turn on **dev mode**, reload the form, and the page lists every question with its state (queued, running, done, unverified, failed, rejected) and a full event timeline: detection, queue wait, the exact prompt sent to Claude (images as a size note, no base64), each round with feedback, searches and fetched pages, the answer and its sources. **Copy JSON** puts the whole log on the clipboard.

The log keeps the last 600 events locally in `chrome.storage.local`. It never contains your API key. The service worker console (`chrome://extensions`, Forms Solver, "service worker") shows the raw logs.

## Development

```sh
npm install
npm run build     # src/ -> extension/
npm test          # parser (on saved form HTML) + source trust rules + host/CLI unit tests
npm run e2e       # Chromium + extension + real API; key from env or .env
E2E_BACKEND=subscription npm run e2e   # same through Claude Code (skipped if the CLI is not logged in)
```

Before the first browser test run `npx playwright install chromium`.

Layout:

| Path | What it is |
| --- | --- |
| `src/` | Source: content script, service worker, solver, parser, source trust rules |
| `extension/` | The unpacked extension (popup, options page, `_locales/`, built bundles) |
| `host/` | Native Messaging helper that runs the Claude Code CLI |
| `public/` | Published with GitHub Pages: the provider and model list (`models.json`) |
| `scripts/` | Build, helper installer, dependency audit |
| `tests/` | Unit tests and the browser e2e test |
| `openspec/` | Design specs and change history |

Translations live in `extension/_locales/<lang>/messages.json`. To add a language, copy `en/messages.json`, translate the values and keep the keys.

## Contributing

Issues and pull requests are welcome. Please run `npm test` before opening a PR and keep changes focused.

## Disclaimer

Forms Solver is an independent, unofficial project. It is not affiliated with, endorsed by or sponsored by Anthropic. "Anthropic" and "Claude" are trademarks of Anthropic, PBC, used here only to name the service the extension works with.

## License

[MIT](LICENSE)
