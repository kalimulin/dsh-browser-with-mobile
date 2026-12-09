# Mobile testing means operator-declared device emulation, not real devices

This plugin tests the mobile version of a web application by applying a mobile identity — viewport, device pixel ratio, user agent, touch, orientation — to the same managed Chromium context it already runs, and every identity is a **Device Profile** the operator declares (or one of a small built-in set the operator may override). An Agent may only name a profile and an orientation; it never supplies an identity of its own. One profile applies to one session, so a run across several devices is several start/stop cycles.

## Considered Options

- **Real Android device or emulator over CDP** (`adb forward` + `--remote-debugging`): the only way to prove behaviour on a physical phone, but it makes every run depend on attached hardware or an emulator image, and the driver would need a second launch path, its own cleanup, and its own failure vocabulary.
- **Device cloud** (BrowserStack, Sauce Labs, LambdaTest): real devices at scale, but requires credentials, external network egress, and an operator policy for one more remote party — a separate decision, not a flag on this plugin.
- **Native app testing via Appium** (APK/IPA): a different driver with no DOM and therefore no semantic refs, which is the whole point of this plugin.
- **Letting the model supply arbitrary viewport/user-agent values**: maximum flexibility for an Agent, but it puts unreviewable identity strings into a tool argument and makes runs unreproducible.

## Consequences

- The built-in catalog is a curated projection of the `playwright-core` device registry; every built-in name is test-pinned to that registry so a Playwright upgrade that drops a device fails loudly instead of silently changing what a profile means.
- iOS profiles run on Chromium: they reproduce the viewport, ratio, touch and user-agent branches of a page, and prove nothing about Safari's engine. This is stated in the README and in the glossary rather than left for a reader to infer.
- The desktop identity (`desktop`, 1280×800) stays the default and is itself a catalog entry, so desktop runs are unchanged and an operator can override it like any other profile.
- Landscape is a property of the session, not a runtime rotation: the portrait identity is shipped whole, and landscape is the same device with the orientation's ready-made dimensions.
