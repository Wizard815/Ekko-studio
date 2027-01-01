# ekko-cli in Studio

ekko-cli is the bash-first terminal agent. It was called Studio-cli, then Ithaca.
Its code and full guide are in their own repo, under their own license:
[Wizard815/Ekko-CLI](https://github.com/Wizard815/Ekko-CLI) ([guide](https://github.com/Wizard815/Ekko-CLI/blob/main/docs/ekko-cli.md)).

This page covers only Studio's side of it. Copies of the code that were in this
repo before the move keep this repo's license.

## Inside Studio

Studio lists **ekko-cli** as an agent you can pick for a chat (New chat →
agent). It is a built-in Studio plugin (`plugins/builtin/studio-cli`), on from
the first start; turn it off under Plugins. Nothing is re-written for Studio:
every message starts the real `ekko-cli` program in the chat's folder, loads
the chat it saved last time and passes back text, thinking, tool calls and
token counts. So the tools, the modes and the wall are the same as in a
terminal.

| In Studio | What ekko-cli does |
|---|---|
| Ask | `ask` mode. Commands that only look run at once. Anything else shows Studio's approval card (also on your phone and in Mattermost, if you set those up). No answer means no. |
| Full Access | `full` mode. What ekko-cli asks about even then (commands that can wreck the machine, reading keys, an auditor or hook doubt) is **refused**, with a line saying so. Studio would answer those with an automatic Yes that nobody saw. Switch the chat to Ask to decide them yourself. |
| A Studio model | The model you pick, through Studio's model door, with a key that only lasts for that message. ekko-cli gets its own home folder per Studio user and profile, and **none of the Studio server's keys**: no house add-ons, only the tools Studio hands that run. |
| ekko-cli's own setup | Off until a super admin ticks it in the plugin's settings, and then for super admins only. ekko-cli runs as it is set up on the Studio machine: its config, its model list, its house add-ons and run gateway, its saved chats. A chat started here shows up in `ekko-cli -r` in a terminal on that machine. |

It needs the `ekko-cli` program on the Studio machine. The Docker image has
it, built from the commit pinned as `EKKO_CLI_REF` in the `Dockerfile`. Elsewhere put it on the PATH, or set `STUDIO_CLI_BIN` (or the plugin's
"Path" setting). The agent card says so when it is missing.

What goes wrong:

- **"The ekko-cli program wasn't found".** See the line above.
- **A chat forgets what was said.** ekko-cli's saved chat was deleted, or the
  chat moved between "a Studio model" and "its own setup" (two different
  home folders). It then starts a new saved chat and is given the last part of
  Studio's copy of the conversation as context.
- **ekko-cli's own setup says it is turned off**, or "only a super admin".
  That is the switch above. It hands out the machine's own keys, so it is not
  for family logins.
- Stopping a run in Studio stops ekko-cli and its command. A background job
  (`background: true`) ends with the message that started it.

Tests: `npx vitest run tests/server/studio-cli-plugin.test.ts`
(`STUDIO_CLI_TEST_BIN=/path/to/ekko-cli` also runs the real program against a
stand-in model).
