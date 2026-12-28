# QOR Ecosystem Contract — Semantic HTML Attributes (Season 02+ / `031` Onwards)

> **Applies to:** Standalone HTML experiments starting from **`031`** (Season 02 and beyond).  
> **Season 01 (`001`–`030`)** remains untouched.

---

## 1. Purpose & Design Philosophy

QOR experiments are built for **100% creative and technical freedom**: contributors and AI experiment builders may use any rendering stack (Canvas 2D, WebGL, Three.js, SVG, Web Audio, CSS physics), any visual identity, and any responsive layout.

To make every future experiment **immediately discoverable** by automated QA harnesses, accessibility checks, and QOR showcase tooling—without adding any runtime library or coupling your simulation logic—Season 02+ experiments adopt a lightweight set of **passive `data-qor-*` HTML attributes**.

- **Zero runtime overhead:** Pure HTML metadata (identical in spirit to `data-testid` and ARIA landmarks).
- **Zero lock-in:** Your experiment runs identically standalone offline, inside `/experiments/<id>/index.html`, or in automated test runners.
- **Safety by declaration:** Destructive or state-disrupting controls are explicitly marked so automated harnesses never trigger file pickers, full-screen traps, or accidental wipes.

---

## 2. Semantic Attribute Reference

| Attribute | Target Element | Values | Description |
| :--- | :--- | :--- | :--- |
| `data-qor-stage` | Primary `<canvas>` or 3D viewport container | `"primary"` | Marks the main interactive visual stage of the experiment. |
| `data-qor-stage-mode` | Same element as `data-qor-stage` | `"drag"` \| `"hover"` \| `"tap"` | Declares the primary pointer interaction style the stage responds to (`drag` for orbit/move, `hover` for cursor-reactive fields, `tap` for spawn/impulse). |
| `data-qor-start` | Primary start / enter button on a splash or intro overlay | *(boolean attribute)* | Identifies the single safe entry button to dismiss an intro screen and begin the live simulation. |
| `data-qor-hook` | The most visually compelling preset or action button | `"1"` | Identifies the signature first-impression visual preset or action to showcase immediately. |
| `data-qor-control` | Safe interactive showcase controls | `"preset"` \| `"slider"` \| `"toggle"` \| `"tab"` \| `"select"` \| `"action"` | Marks controls that are safe to exercise during automated showcases and smoke tests. |
| `data-qor-range` | Optional on `<input type="range">` | `"min,max"` (e.g. `"90,240"`) | Optional visually pleasing sweet-spot bounds inside the slider's full `min`–`max` range (avoids extreme or blank edge states). |
| `data-qor-drawer-toggle` | Mobile panel / control drawer open-close button | *(boolean attribute)* | Allows responsive mobile harnesses (`390×844`) to reveal and collapse stacked control drawers cleanly. |
| `data-qor-lang` | Language switch button (AR ↔ EN) | `"toggle"` \| `"ar"` \| `"en"` | Identifies the experiment's language switcher for pre-session locale synchronization. **Always combine with `data-qor-danger`** so automated walkthroughs never flip language mid-run. |
| `data-qor-danger` | Disruptive or destructive controls | *(boolean attribute)* | Strictly excludes the element from automated interaction. **Must** be placed on Reset, Clear, Delete, Language Toggle, Sound Mute, Save/Export, Open File (`<input type="file">`), Snapshot Download, Fullscreen, and Help/Modal triggers. |

---

## 3. Minimal Annotated Example

```html
<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Quantum Wave Lab — QOR</title>
</head>
<body>
  <header>
    <button id="btn-sound" data-qor-danger>🔇</button>
    <button id="btn-lang" data-qor-lang="toggle" data-qor-danger>EN</button>
    <button id="btn-reset" data-qor-danger>Reset</button>
    <button id="btn-drawer" data-qor-drawer-toggle aria-label="Controls">☰</button>
  </header>

  <main>
    <canvas
      id="stage"
      data-qor-stage="primary"
      data-qor-stage-mode="drag"
    ></canvas>

    <aside id="controls">
      <button data-qor-hook="1" data-qor-control="preset">Double Slit Interference</button>
      <button data-qor-control="preset">Standing Wave</button>

      <label>
        Frequency
        <input
          type="range"
          min="1"
          max="100"
          value="42"
          data-qor-control="slider"
          data-qor-range="20,85"
        />
      </label>

      <select data-qor-control="select">
        <option value="gaussian">Gaussian Packet</option>
        <option value="plane">Plane Wave</option>
      </select>
    </aside>
  </main>
</body>
</html>
```

---

## 4. Compatibility & Quality Checklist (Season 02+)

Every standalone experiment submitted for Season 02+ should satisfy both the **QOR Governance Gate** (`npm run check`) and this semantic contract:

1. **Single self-contained HTML file** (`≤ 2 MB`), lowercase ASCII ID (`NNN-kebab-case`).
2. **External scripts restricted** to the allow-listed HTTPS CDNs (`cdn.jsdelivr.net`, `unpkg.com`, `cdnjs.cloudflare.com`, `esm.sh`) or bundled inline for 100% offline reliability.
3. **Viewport resilience:** Use `min-height: 100vh; min-height: 100dvh;` and verify zero horizontal overflow on both Desktop (`1440×900`) and Mobile Portrait (`390×844`).
4. **Bilingual auto-initialization (`navigator.language` & `?lang=ar|en`):**
   - On startup, every Season 02+ experiment **must** resolve its initial language in this exact priority order:
     1. Explicit URL query parameter `?lang=ar` or `?lang=en`.
     2. Browser locale via `navigator.language` (`/^ar\b/i.test(navigator.language || '') ? 'ar' : 'en'`).
   - Immediately sync `document.documentElement.lang` (`"ar"` or `"en"`) and `document.documentElement.dir` (`"rtl"` or `"ltr"`).
   - Mark the language switcher button with both `data-qor-lang="toggle"` and `data-qor-danger`.
5. **Security hygiene:** Never access `window.top.location`, `window.parent.location`, `document.cookie`, or parent storage; never embed API keys or tokens.
6. **Semantic tagging:** Annotate the primary stage (`data-qor-stage="primary"`), at least one signature hook (`data-qor-hook="1"`), safe showcase controls (`data-qor-control`), language toggle (`data-qor-lang`), and all disruptive controls (`data-qor-danger`).
