# Working on Lamp

Lamp is a Mac app that builds other Mac apps with an LLM agent. Read `README.md` for what it is and
`RELEASING.md` for how it ships. This file is for whoever (or whatever) edits the code.

This file holds only what every change needs. How each part of Lamp works, and the rules that apply to just that
part, are in the guides in `docs/development/`. **Before changing a part of Lamp, read its guide** (the table at
the end); a change that crosses parts reads each of theirs. The guides are plain links, never imports, so
nobody has to load all of them to work on one: keep it that way, and when you add a rule, put it in the guide for
the part it governs. Only a rule that every change must follow belongs here.

## Rules for every change

- **Keep the three engines in step.** Lamp drives three coding agents, chosen in Settings → Building: **pi**
  (bundled), **Claude Code** and **Codex**. Each is set up in `Sources/Lamp/Engines.swift` (`Agent.run`, one `case`
  per engine) and read by its own parser (`parseClaude`, `parseCodex`, pi's in `Agent.parseLine`). A capability
  given to one engine is given to every engine that can take it, in the same change: tools (defined once, in
  `Resources/lamp-tools.json`), their rules in the system prompt, approvals, what the chat shows, models. Which
  copy of an engine runs is decided only in `EngineInstall.path(for:)`. Before opening a PR that touches any of
  this, check each engine's `case` in `Agent.run` and its parser, and say in the PR description which engines you
  tried. Details: [engines](docs/development/engines.md).
- **Keep guidance consistent wherever it appears.** Keep each policy or library recipe in one authoritative place;
  other guidance points to it. Which library an app or game is built with, and how to use it, is a skill's (in
  `Resources/skills`): tool descriptions in `Resources/lamp-tools.json` and the prompts and kind guidance in
  `Sources/Lamp` say what to make and which skill to read, without choosing a library. Exact file paths, ownership
  declarations ("Web/three/ is Lamp's") and support facts supplied at run time (a folder and the version in it) may
  name a library without choosing one. When the authoritative source changes, update any affected references and
  remaining summaries in the same PR: tool descriptions, prompts, skills, and relevant comments and development docs.
  Before opening the PR, use `git grep` for both the old wording and related terms, and inspect each match in
  context: the test is that nothing contradicts the source, not that a name never appears. Preserve accurate narrower
  exceptions and historical descriptions; never use a blind replacement. Report any external documentation that also
  needs updating.
- **Approvals and privacy hold for every engine.** Shell commands go through `/agent/approve` whichever engine runs
  them, and file access outside the app's folder is checked the same way (`Privacy.verdict`); a command never skips
  approval because it looks like a read. Lamp's own commands over what's in an app's folder run in the app's
  sandbox (`Sandbox.run`, never `Shell.run` directly). The one exception is the person's own coding agent driving
  Lamp over MCP (`OutsideWork`): it isn't one of Lamp's engines, so its own shell and file edits are under its own
  approvals, never `/agent/approve`; everything Lamp does for it (taking a folder on, building, opening, sharing) keeps
  Lamp's checks. Details: [approvals and privacy](docs/development/approvals-and-privacy.md).
- **Lamp's own files in generated apps are written afresh, so fix them at their source.** `Sources/LampSupport.swift`,
  `build.sh` and `Package.swift` in every app are rewritten before each build (`Template.writeOwnedFiles`); a change
  to them belongs in `Sources/Lamp/Template.swift`. That file holds `LampSupport.swift` as a Swift string: after
  editing it, extract and type-check it (`swiftc -typecheck`), and bump anything that detects an outdated app
  (`Store.open` rebuilds apps built by an older Lamp). Details: [generated apps](docs/development/generated-apps.md),
  and [live changes](docs/development/live-reload.md) for anything that affects how an open app takes a change.
- **Names on disk and on the network come from `Edition`.** A build from source is Lamp Dev, a separate app with
  its own bundle id, folders, ports, URL scheme and Keychain entries, and a build from a worktree is an instance of
  its own; `Sources/Lamp/Edition.swift` is the one place these come from. Details:
  [Lamp Dev and instances](docs/development/lamp-dev-and-instances.md).
- **Ask a kind of app what it can do, not which kind it is.** Each kind is one `Target` in `Sources/Lamp/Targets/`;
  code outside it asks (`hasMac`, `hasIOS`, …) rather than checking the kind. Details:
  [kinds of app](docs/development/kinds-of-app.md).
- **A wish's chat is one screen.** It's drawn by `ChatScreen` (LampSidebarKit) from the state Lamp sends, beside a Mac
  app and in Lamp's own panel alike, and never in Lamp's window, which is the desk. What the chat shows or does is
  added to that state and that screen, never to one place it's drawn. Details: [chat](docs/development/chat.md).
- **Screens are for doing, not explaining.** On-screen words are short and plain, a control appears once it
  works, and a thing is shown where it's chosen. A new card or card state gets its entry in the gallery in the same
  change. Details: [interface](docs/development/interface.md).

- **A review records the environment it ran in.** Before a review is concluded, run the check in
  [review verification](docs/development/review-verification.md) in the workspace and paste its raw output
  under a `Verification output` heading in the review. It is read-only and short, and it is how a failure of
  the change is told apart from a failure of the sandbox.

## Naming: Lamp and Lamp

The app is called **Lamp**: that's the name in everything the user reads (the interface, Help, the agent's
words to the user, the "Customize with Lamp" command in generated apps, the bundle and the DMG). **Lamp** is its
code name and stays in code, comments, type names (`LampSupport`, `LampAI`, …) and in everything existing
installs depend on: the bundle ID `dev.lamp.host`, `~/Library/Application Support/Lamp`,
`~/Applications/Lamp Apps`, the `lamp://` scheme, the `.lampapp` extension and the signing certificates.
Renaming any of those needs a migration, not a find-and-replace.

## Conventions

- Comments explain why, in plain prose; user-facing text never names files, types or frameworks.
- Write American spelling (color, center, license, favorite) in everything: on-screen words, prompts and skills, docs and
  comments. The agent picks up whatever spelling surrounds it. Names in code that existing apps or saved data depend on
  (`LampNetwork.neighbours`) stay as they are.
- Lamp is open source, so everything that goes to the repository is public: files, commit messages, PR descriptions and
  their screenshots. None of them names a person, a personal device or a hostname, or mentions meetings, what someone
  said, users or customers, or someone's own apps and the feedback on them. Say why a change is needed from the code and
  what was observed, in general terms ("a big web game"), and use made-up examples in tests, the gallery and
  screenshots. Files committed to the repo also never narrate a particular session or test run; what was tried and its
  numbers go in the PR description.
- Verify in an isolated harness app rather than in the user's apps, without taking over the screen others are using:
  see "Checking a change beside other work" in [Lamp Dev and instances](docs/development/lamp-dev-and-instances.md).
- No attribution lines in commits or PR descriptions.

## Guides

Read the guide for the part you're changing before you change it. A section named in quotes in one guide
("Generated apps", "Kinds of app", "Apps for both") is found by its heading in the guide listed for it here.

| Guide | Read it when the change touches |
| --- | --- |
| [engines](docs/development/engines.md) | Keep the agent harnesses in step: `Engines.swift`, `EngineInstall`, the tools in `lamp-tools.json` and the MCP endpoint, prompt rules, memory, switching engines, skills, pictures shown to the agent, how big a conversation grows, queued messages, tool names in the chat, models, what answers apps, using other apps |
| [chat](docs/development/chat.md) | How the agent talks: `Talk`, cards, `ask`, `progress`, the chat's timeline, its activity line and folded steps; the chat's one screen (`ChatScreen`, `SidebarState`) and Lamp's chat panel (`ChatPanel`, `SetupSheet`) |
| [approvals and privacy](docs/development/approvals-and-privacy.md) | `/agent/approve`, `Privacy`, the sandbox, file access outside an app's folder, data snapshots |
| [desk](docs/development/desk.md) | The desk, Lamp's only window: wishes as icons, opening a wish, starters and their checks |
| [Lamp Dev and instances](docs/development/lamp-dev-and-instances.md) | Two Lamps on one Mac: `Edition`, worktree instances, checking a change beside other work, `dev-data.sh`, `fresh-start.sh`, `LAMP_PRETEND_MISSING` |
| [kinds of app](docs/development/kinds-of-app.md) | `Platform`, `Targets/`, a kind's identity, guidance, recipe, part and setup; `Destination`; the table of what each device can run (`Places`) |
| [iPhone](docs/development/iphone.md) | iPhone apps, the simulator and phones, Apple TV and Vision Pro; Apps for both the Mac and the iPhone |
| [Android](docs/development/android.md) | Android apps, the emulator and Android devices |
| [devices](docs/development/devices.md) | Devices as data (device integrations), games and their places, and screens |
| [TV](docs/development/tv.md) | TV apps |
| [wishes](docs/development/wishes.md) | Wishes of more than one app: parts, plans, how a wish's apps reach each other |
| [Apple services](docs/development/apple-services.md) | iCloud, Apple Health, work while an iPhone app is closed, photos, location, weather, music and the home |
| [generated apps](docs/development/generated-apps.md) | Generated apps: Lamp's owned files, `Template.swift`, permission reasons, `use_app` and handover, the wand and the chat beside an app, quitting, `capabilities.json` |
| [live changes](docs/development/live-reload.md) | A change going into an open app: `LiveReload`, `LiveSlots`, the live copy, statics, removed properties and files, the live cases |
| [app extensions](docs/development/app-extensions.md) | 3D scenes and games, widgets, Home Screen widgets and Live Activities, Apple Watch, App Intents, share extensions and Spotlight |
| [services](docs/development/services.md) | Services the person already uses: sign-in on the service's page, personal tokens, open data, the app's secrets |
| [interface](docs/development/interface.md) | Any screen: Settings, the welcome, the chat's cards, the gallery |
| [website](docs/development/website.md) | `site/` (lamp.dev) |
| [lamp from a terminal](cli/README.md) | `cli/`: lamp's command line in Node, which makes, runs, looks at, uses and shares an app from its folder with Lamp's app closed (a web app or game in a browser, a Mac app built and run, a page put on an Xbox or on Android), and the skill that teaches a coding agent to use it; `scripts/cli-files.sh` for the files it takes from Lamp's own code; and `LampCLI`, through which Lamp's app has it do what's its own instead of doing it again in Swift |
