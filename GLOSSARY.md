# DSH Browser

Managed browser automation for DeepSeek Harness: one isolated Chromium context per Agent scope, semantic references instead of selectors, bounded evidence.

## Language

**Operator**:
The person who deploys and configures this plugin in a DSH profile. Owns policy: the navigation allowlist and the catalog of **Device Profiles**.
_Avoid_: admin, user, owner (owner is the Agent scope).

**Managed Session**:
One isolated browser context owned by exactly one Agent scope, backed by a temporary user-data directory that is destroyed on stop.
_Avoid_: browser instance, browser, tab.

**Observation**:
A bounded projection of the page's observable semantic nodes, taken at one epoch, that mints the **Refs** valid until the next action.
_Avoid_: snapshot, DOM dump, page state.

**Ref**:
An opaque, short-lived handle bound to the original DOM node, used to act on that node and nothing that merely looks like it.
_Avoid_: selector, locator, xpath, id.

**Emulated Device**:
A mobile identity — viewport, device pixel ratio, user agent, touch, orientation — applied to a **Managed Session** so a responsive UI renders as it would on that device. It is not a real device and proves nothing about a physical phone.
_Avoid_: mobile mode, phone view, user-agent spoofing.

**Device Profile**:
An operator-declared, named **Emulated Device** definition that an Agent may select by name at session start; an Agent never supplies an identity of its own.
_Avoid_: preset, device preset, viewport size, device.

**Orientation**:
The portrait or landscape pairing of a **Device Profile**'s viewport, shipped together with the profile so the same device can be tested both ways.
_Avoid_: rotation, screen orientation.

**Device Catalog**:
The built-in plus operator-declared set of **Device Profiles** an Agent names from; the operator extends it and overrides built-in entries by name, and an Agent can neither add to it nor read an arbitrary identity out of it.
_Avoid_: device list, presets, supported devices.

**Desktop Profile**:
The built-in `desktop` **Device Profile** — 1280×800, no mobile flags — that a **Managed Session** uses when no profile is named.
_Avoid_: default viewport, non-mobile mode.
