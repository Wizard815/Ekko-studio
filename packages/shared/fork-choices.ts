/**
 * Upstream features this fork says no to. The one place that turns them off.
 * Not settings: nothing in the UI or the environment changes them. After an
 * upstream merge, keep them false. See docs/upstream-merges.md.
 */

/** EkkoCloud sign-in and remote control of paired Studios (upstream #4019, #4024). */
export const EKKO_CLOUD_ACCOUNT = false as boolean

/** Moving saved APIKey provider addresses to ai.api.tm (upstream #4094). */
export const APIKEY_ENDPOINT_MOVE = false as boolean
