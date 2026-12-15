# Forms Solver

[Polski](README.pl.md)

A Chromium extension (Manifest V3) that answers Google Forms questions with Claude. Open a form, and every question is solved in the background. Text fields fill when you click them, and choice questions get selected when you hover the right option.

Built for Chromium browsers. The helper installer knows Chrome, Chromium, Helium, Brave and Edge. The popup is available in English, Polish, Spanish, German, French, Brazilian Portuguese and Simplified Chinese, following your browser language.

## Features

- **All common question types**: short and long text, date, time, multiple choice, checkboxes, dropdowns, linear scales and grids.
- **Quiet by design**: no UI is injected into the form. A text field is filled when you click it. A choice is selected when you hover the correct option. Wrong options are ignored and nothing is ever deselected.
- **Progress indicator**: while answers are still being prepared, the toolbar icon of that tab shows an amber number (how many are left; hover it for a tooltip). It disappears when all answers are ready, so a field that does nothing yet is just not answered yet.
- **Images included**: pictures in questions and options are sent to the model.
- **Answers are checked on the web**: when the model is unsure, it searches. Homework and answer sites (Brainly, Quizlet, Chegg and similar) and social media are blocked. An answer counts as verified only when one authoritative source or two independent domains back it. This is enforced in code, not only in the prompt.
- **Several answer sources**: your own Anthropic API key, your Claude subscription through the local Claude Code CLI (no API key needed), or Google AI Studio (a Gemini API key). Web verification works with the two Anthropic sources only. Google AI Studio answers from the model's own knowledge, and every factual answer stays marked "unverified".
- **Custom style**: add your own instructions for the answer style.
- **Fast mode** (popup switch): the model answers from its own knowledge and searches only when unsure, with no extra verification round. A typical question takes about 2 s instead of about 10 s, but such answers are marked unverified.
- **Local only**: your key and logs stay in `chrome.storage.local`. There is no server of ours in between: questions go only to the provider you picked. The extension also asks GitHub whether a newer release exists.
- **Models from the API**: the popup asks the provider which models your key can use (Anthropic, Google AI Studio). Until you add a key, and for the Claude Code subscription, it shows a short built-in list.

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

The easiest way: download `forms-solver-extension.zip` from the [latest release](https://github.com/ddxnl/claudiusz/releases/latest), unzip it into a folder and load that folder as shown below (skip the build). The popup tells you when a newer version is out: unzip the new file over the same folder and reload the extension.

To build it yourself you need Node.js and npm.

```sh
git clone https://github.com/ddxnl/claudiusz.git
cd claudiusz
npm install
npm run build        # bundles src/ into extension/
```

Then load it in your browser:

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the `extension/` folder (or the unzipped release folder).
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
- Updates: the popup checks for new releases on GitHub and shows "NEW" on the toolbar icon when one is out. It also checks the helper version. When it is out of date, it shows an "Update helper" button (install made with `install.sh`) or the command to run (git clone: `git pull && npm run install-host`).
- Your plan limits apply (5-hour and weekly windows). When they run out, questions are not sent and the popup shows when the limit resets. You can switch to an API key meanwhile.
- You run your own official Claude Code on your own computer. The terms of your Anthropic plan still apply.

## Usage

| Action | How |
| --- | --- |
| Turn solving on/off | Popup checkbox "Automatic solving", or `Alt+Shift+G` |
| Pick model and effort | Popup (models come from your provider; effort applies to Claude: low / medium / high) |
| Change answer style | Popup, "Custom instructions" |
| Clear cached answers | Popup, "Clear answer cache" |

## Models

The popup asks the provider's own API which models your key can use: `GET /v1/models` at Anthropic, and the Gemini model list at Google AI Studio (only text models that can answer a question; speech, image, live and embedding models are left out). The request carries only your key in a header. The list is stored and asked again after an hour, when you open the popup, and whenever you change the key.

- Until you add a key, when the provider cannot be reached, and always for the Claude Code subscription (it has no model API), the popup shows a short built-in list (`src/models.js`) and says so. For Claude Code the list is the aliases `sonnet` and `opus`, which the CLI resolves to the newest model of that family, so it does not go stale.
- If the model you picked is no longer in the provider's list, the provider's default is used instead.
- Google AI Studio is called only after you allow its address in the browser's permission prompt. The popup shows where your key, the question text and images go, with a button that asks Chrome for that one address. Nothing is sent before you allow it.
- Google AI Studio has no web search, so its answers come from the model's own knowledge and factual answers stay marked "unverified".

## Security and privacy

- The helper runs the CLI with only the WebSearch and WebFetch tools: no shell, no files, no MCP servers, no user settings, in `--safe-mode` (none of your plugins, hooks or skills, so it starts faster). At most 4 runs in parallel, 3 minutes per question.
- `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` are removed from the CLI environment so nothing is billed to an API account by accident.
- Domain blocking in the CLI works through the prompt, rejection of such sources during verification, and a `WebFetch` deny rule for exact hosts. Search hits from those sites never count as confirmation.
- Question text and images are sent to the provider you picked (Anthropic through the API or the CLI, or Google AI Studio) to get an answer. Do not use the extension on forms you are not allowed to share with a third party.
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
