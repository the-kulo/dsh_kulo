# @local/authenticator

A desktop TOTP authenticator as a DSH plugin page: a left-sidebar entry opens a main panel that lists accounts, shows each 6/8-digit code with a countdown, and copies a code on click.

Installed like any local bundle (`bundles/` in this fork); the profile that uses it lists `@local/authenticator` in `dsh.profile.bundles`.

## Layout

| File | Role |
|:--|:--|
| `package.json` | Bundle manifest: `dsh.bundle.patch`, `dsh.client`, locale and icon exports. |
| `cordis.patch.yml` | One Loader row. |
| `index.js` | Host half: empty `apply`; the page is entirely in the browser. |
| `client.js` | **Generated** browser bundle — do not edit. |
| `src/app.js` | TOTP, Base32, protobuf, vault, and the page components. |
| `src/entry.js` | Locale dictionaries and the slot registrations. |
| `build.mjs` | Concatenates `src/*.js` and `vendor/jsQR.min.js` into `client.js`. |
| `vendor/` | Bundled `jsQR` 1.4.0 decoder (Apache-2.0, see `LICENSE-jsQR.txt`) plus its source file. |
| `locale/`, `docs/`, `icon.svg` | Plugin Manager display metadata, detail page, and icon. |

## Build

```sh
node build.mjs
node --check client.js
```

`vendor/jsQR.min.js` is the UMD build of `jsqr@1.4.0` (`https://unpkg.com/jsqr@1.4.0/dist/jsQR.js`), minified once with esbuild:

```sh
node_modules/.bin/esbuild <downloaded jsQR.js> --minify --legal-comments=none --outfile=vendor/jsQR.min.js
```

The browser module table hands a dynamic bundle only platform modules (`react`, `@deepseek-ai/cordis`, ...), so third-party code has to be inlined by `build.mjs`; the UMD wrapper is evaluated with local `module`/`exports` bindings.

## Behavior notes

- Accounts and codes live in `localStorage` under `dsh.authenticator.vault.v1`; nothing leaves the browser, and nothing is sent to the Host or a model.
- Codes are computed with WebCrypto HMAC (SHA-1/256/512), which needs a secure context — `127.0.0.1` and the desktop app both qualify.
- Import accepts `otpauth://`, Google Authenticator's `otpauth-migration://` payloads (as text or as a QR image), and this plugin's own JSON backup.
