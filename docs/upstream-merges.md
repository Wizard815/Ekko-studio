# Upstream merges: what this fork says no to

This fork takes new Ekko Studio releases, except for the features below. Their
code stays in the tree so the next merge is small. After a merge, check that
each one is still off.

| Upstream change | Here | Where it is held |
|---|---|---|
| EkkoCloud sign-in and remote control of paired Studios (#4019, #4024) | Off. No sign-in row, no copy-pairing-code button, no calls to the account API or its relay | `EKKO_CLOUD_ACCOUNT` in `packages/shared/fork-choices.ts` |
| Move saved APIKey addresses to `ai.api.tm` (#4094) | Never runs. Saved settings, imports and usage checks keep the saved address. The two APIKey presets stay on `api.apikey.fan`, because a saved Provider without its own address uses the preset's | `APIKEY_ENDPOINT_MOVE` in the same file |
| App browser opens any loopback port (#4054) | Only Studio's own port and the dev frontend port (`HERMES_WEB_UI_FRONTEND_PORT`, 8649). Others get `port_not_published` | `services` in `packages/server/src/modules/studio/services/app-relay/browser-tcp.ts` |

- The two switches are constants on purpose: no setting or environment
  variable turns them on.
- The Studio app's own pairing (Connections → App, LAN and cloud) is not part
  of this and still works. It still uses Ekko's relay for cloud pairing.
- You can still type `ai.api.tm` as a Provider address yourself.
- The three changelog lines for these features are commented out in
  `packages/client/src/data/changelog.ts`.
- What goes wrong: a merge that adds a new EkkoCloud call outside
  `websitePost` or `createRemoteSocket` gets past the switch. Search the diff
  for `ekkostudio.xyz` and `ekkolearnai.com`.

Tests that hold this: `tests/client/ekko-cloud-off.test.ts`,
`tests/server/app-browser-tcp.test.ts`,
`tests/server/model-target-startup-import.test.ts`,
`tests/server/studio-provider-store.test.ts` and
`tests/e2e/navigation-settings.spec.ts`.
