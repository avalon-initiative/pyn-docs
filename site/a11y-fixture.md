---
title: Accessibility fixture
description: Every content style the docs use, for the accessibility check. Built only with PYN_DOCS_FIXTURES=1.
search: false
---

# Accessibility fixture

Body text with a [link](./index.md), `inline code`, **bold**, *emphasis* and an issue reference. Muted elements, tables,
callouts and highlighted code follow, so the check sees each colour pair the theme uses.

## Callouts

> [!NOTE]
> A note with `inline code` and a [link](./index.md).

> [!TIP]
> A tip with `inline code` and a [link](./index.md).

> [!IMPORTANT]
> Important text with `inline code` and a [link](./index.md).

> [!WARNING]
> A warning with `inline code` and a [link](./index.md).

> [!CAUTION]
> A caution with `inline code` and a [link](./index.md).

::: info
An info block.
:::

::: tip
A tip block.
:::

::: warning
A warning block.
:::

::: danger
A danger block.
:::

::: details Details
Hidden text.
:::

## Code

```bash
# A comment
pyn lock Content/Maps/level.umap --renew   # trailing comment
echo "string $HOME" 42
```

```toml
# Policy
[meta]
lease_hours = 8

[[rules]]
pattern = "**/*.umap"
mode = "exclusive"
```

```json
{ "ok": true, "count": 3, "name": "demo", "items": [null] }
```

```rust
// Leased lock
fn renew(lock: &mut Lock, now: u64) -> Result<(), Error> {
    lock.expires = now + 8 * 3600;
    Ok(())
}
```

```ts
const answer: number = 42 // comment
export function hello(name: string) {
  return `hello ${name}`
}
```

## Table

| Mode | Meaning |
| --- | --- |
| `shared` | Merged |
| `exclusive` | Locked |
