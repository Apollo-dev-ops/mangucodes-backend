# Archived server modules from the app repository

These six files existed only in `mangucodes-app` (`server/_core/`). They are
Manus WebDev template modules. The server repository had already replaced them
with `groq.ts`, `chatTypes.ts`, `messageTypes.ts`, `notifications.ts` and the
Cloudflare R2 adapter under `server/storage/`, so no code here is imported.

They are kept byte for byte, as `.ts.txt`, so the build never compiles them and
nothing is lost when the app repository lost its server copy (Stage 2, item 2.1,
2026-12-25). Source commit in `mangucodes-app`: `a409afe`.

| File | SHA-256 |
| --- | --- |
| `dataApi.ts` | `789a35c8bd1651560d08bfaae03e41bb55d99d00cca30c460bb1c3ea4d002ca9` |
| `heartbeat.ts` | `ceacceb39d5b9b9b0d5d2b24da9d84ac398c9eb7d64932dcb8a0b4ea603386e3` |
| `imageGeneration.ts` | `52d7016bcd730084e5cf8660141a0071c6160bdf3f5fbc6f3a5367d893c75908` |
| `llm.ts` | `dc7835000c462078c21b10d8261a5a52612c10a1418b5c2213b00e26a16d8a80` |
| `notification.ts` | `2a8ca16560631528771f2b07ea2b7d1db8ba84622338587882a44f66bb4c98db` |
| `voiceTranscription.ts` | `b54d7894f85dfd7d8a3eef57a9a0cfa76d4c9c49bc25d7ae384c4a6c76485d25` |

To check a copy:

```sh
sha256sum docs/archive/app-repo-server/*.txt
```

`AETHER_PHASE_5_AUDIT.md` in this folder came from the same repository
(`docs/`). It was the only document the server repository did not have.
