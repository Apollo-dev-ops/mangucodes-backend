# ManguCodes Search 2.0

Implementation and QA report for the Search 2.0 discovery experience.

Branch: `qa/production-readiness` (not merged, not deployed).

## 1. Design tokens used

The brief listed Paper `#F7F3E8`, Ink `#141416`, Cobalt `#2F44D8`, Electric lime `#C6F432` and Warm muted `#5C594F`. Those are not the tokens in this repository. The brief said to use the tokens already in place when the listed ones are wrong, so Search 2.0 uses the existing ManguCodes palette from `theme.config.js`:

| Role | Semantic token | Light | Dark |
| --- | --- | --- | --- |
| Paper (background) | `background` | `#F1F4F7` | `#08080B` |
| Ink (primary text) | `foreground` | `#08080B` | `#FFFFFF` |
| Cobalt (accent) | `primary` | `#1525C5` | `#A9B4FF` |
| Accent surface | `accentSurface` | `#E9ECFF` | `#202A60` |
| Warm muted | `secondaryText` / `mutedText` | `#616164` | `#BFC3DC` / `#9298AB` |
| Line | `border` | `#D9DEE7` | `#343746` |

Typography follows the existing system: Space Grotesk (display), DM Sans (interface and body), JetBrains Mono (codes, counts and ranks). No new palette, font or theme provider was added. All screens read colours from `useDesignColors()` / `useColors()` and use kit components (`Screen`, `Card`, `Chip`, `Button`, `Pagination`, `EmptyState`, `ErrorView`, `Toast`, `Skeleton`).

## 2. Figma prototype status: BLOCKED

Figma file: https://www.figma.com/design/AF1LTEPscyWzd775SWcRhU

The connected Figma app is read-only in this environment:

- It exposes file/node read, image render and comment tools only. There is no tool to create or edit frames, components, variants or prototype connections.
- The file metadata is readable ("ManguCodes Search 2.0 Prototype", owner account), but the file is empty (blank thumbnail) and the node discovery call returns a malformed/empty document response.

Therefore the editable Figma prototype (pages, frames, components, variants and interactive flows) was **not created**. It is not claimed as complete.

Design handoff spec for the designer (all values match the implemented screens and the tokens above):

Pages: `Search Design System`, `Mobile Search Experience`, `Tablet Search Experience`, `Desktop Search Experience`, `Prototype Flows`.

Mobile viewport: 390 × 844. Frames: A Search Landing, B Dedicated Search, C Search with Recent Searches, D Search Results, E Results with Category Filter, F Tags – Include, G Tags – Exclude, H Tag Groups Expanded, I Tag Groups Collapsed, J Empty Results, K Loading, L Error/Offline, M Results with Selected Filters. Tablet frames: Landing, Search, Results, Tags. Desktop frames: Landing, Results, Tags (existing 236 px left sidebar, content capped at 820–1180 px).

Components and variants (Default, Hover, Pressed, Selected, Disabled, Loading): search entry field, search input header (back + input + Search button), history chip, popular search row (rank + term + count + arrow), category filter chip, result row (40 px type icon + title + 2-line description + meta), content type icon container, tag option chip (count included), include/exclude tab, expandable category header (label + count), selected tag chip (cobalt = included, ink = excluded, remove icon), Reset button, Submit button, empty state, loading row, error state.

Flows: global search icon → Landing; Landing search entry → Dedicated Search → submit → Results; Landing history chip → Results; Landing tags surface → Tags → select include → Submit → Results; Tags → Exclude tab → select → Submit → Results; Tags → select → Reset; Results → back to Search → back to Landing; Tags → expand group → select tag → collapse group.

## 3. Navigation and routes

The old single `app/search.tsx` was replaced by four separate routes. There is no internal Home | Search | Tags bar.

| Screen | Route | Entry point |
| --- | --- | --- |
| A. Search Landing | `/search` (`app/search/index.tsx`) | Global Search icon on Home, Learn and Commons; all existing `router.push("/search")` calls |
| B. Dedicated Search | `/search/query` (`app/search/query.tsx`) | Landing search entry surface |
| C. Find Content by Tags | `/search/tags` (`app/search/tags.tsx`) | "Find content by tags" surface on Landing; "Edit tags" on Results |
| D. Search Results | `/search/results` (`app/search/results.tsx`) | Query submit, history chip, popular term, tag Submit, category browse |

- The Landing search bar is a button. It does not accept inline input; it opens Screen B.
- Back buttons use `router.back()` with a safe fallback to the previous search screen.
- Results params: `q`, `include`, `exclude`, `type` (comma-separated tag keys).

## 4. Backend integration

Files: `server/search/taxonomy.ts`, `server/search/engine.ts`, wired in `server/routers.ts` under the existing `search` router.

Flow: UI → tRPC `search.results` → zod validation → tag sanitising → provider registry → providers → ranking + dedupe → normalised results.

New procedures (existing `search.query` contract kept):

- `search.results({ q?, include?, exclude?, contentType?, page?, limit? })` returns `{ items, total, page, pageSize, pages, counts, partial, unavailable, include, exclude, contentType, dropped }`.
  - `items` are normalised: `{ id, type, title, description, meta[], author?, date?, href, tags[] }`.
  - `counts` has real per-type totals for the category chips.
  - `limit` is capped at 30, `page` at 50, per-provider fetch at 90 rows.
- `search.meta()` returns tag categories with real counts per tag, content types with counts, and popular search terms.

Providers (each isolated; a provider error sets `partial: true` and does not fail the request):

| Provider | Source | Destination |
| --- | --- | --- |
| Lesson | published lessons in published learning paths | `/learn/[path]/[lesson]` |
| Problem | published problems | `/problem/[slug]` |
| Project | projects | `/project/[slug]` |
| Post | community posts | `/post/[id]` |
| Member | public member profiles only | `/member/[username]` |
| Event | non-cancelled club events | `/event/[slug]` |
| Resource | library books | `/book/[id]` |

Tag taxonomy (`server/search/taxonomy.ts`): Topics (10), Technologies (10), Difficulty (Beginner / Intermediate / Advanced) and Content Type (7). Tags match real fields on token boundaries (for example "Java" does not match "JavaScript"; "C++" matches "C++"). Difficulty maps real stored values (`easy`/`beginner`/`developing` → Beginner, `medium`/`intermediate` → Intermediate, `hard`/`advanced`/`expert` → Advanced). Unknown tag keys are dropped. A tag can never be in both sets: exclusion wins, and the server enforces this even if a client sends both.

Include and exclude rules: an item must match at least one included tag (when include tags exist), and must match no excluded tag.

## 5. Data honesty

- Result counts, category counts and tag counts are computed from the database on each request. Nothing is hardcoded.
- Popular searches on the landing page are the four busiest topics plus the two busiest technologies, ranked by how many published items carry the tag. The UI says this. They are not invented query logs.
- The four learning paths, 49 lessons, thousands of problems, books and community content that exist today are the only sources.

## 6. Permissions and security

- Private messages, direct messages, private channels, support tickets and staff-only records are not providers.
- Fixed two legacy leaks: `search.query` and `commons.search` returned messages from any conversation. Both now join public channels only.
- Private member profiles are never returned by member search or counted in member tag counts.
- Private GitHub repository data is never selected or returned; projects expose only title, summary, tech stack, status, author and date.
- Only the approved library book resources are searchable (`kind = 'book'`), linked to `/book/[id]`.
- Search history is stored only on the device in AsyncStorage under `mangucodes.search.history.v1` (same store as the theme preference); it is never sent to the server.
- LIKE patterns from the query are escaped, and regex tag patterns are built from a fixed server-side keyword list. The raw query is never used as a regular expression.

## 7. Client behaviour

- Landing: compact heading, search entry, full-width tag surface, private history card (chips, Clear, empty state, 6 visible with Show all up to 10) and popular searches card (rank, term, real count, arrow, thin dividers, skeleton, error retry, empty state).
- Dedicated search: back, input with clear, Search button, recent-search suggestions that populate and submit, browse categories with real counts. Empty submit shows an inline validation message. Keyboard submit works (`returnKeyType="search"`).
- Tags: Include / Exclude tabs, selected tags (cobalt = included, ink = excluded, remove control, Clear all, legend), Popular / A–Z sorting (real counts; alphabetical), expandable groups with a tag count badge, multi-select, Reset and Submit in a fixed bottom bar padded by the safe-area inset. Tags with zero content are hidden.
- Results: back, editable search header, heading, submitted query, real count, "Sorted by relevance", Active tag filters with remove and Edit tags, category chips with counts (wrapped on tablet/desktop, horizontal scroll on mobile), compact rows with type icon, highlighted query terms in cobalt, description, single-line meta with author and date where relevant, thin separators, pagination.
- States: initial, loading (skeleton rows + live region), success, empty, partial (provider failure banner), error with retry, offline error message, restricted-results note ("Only public profiles and published content are shown").
- Stale requests: React Query keys include query, filters, type and page, so an older response cannot overwrite a newer one.
- Motion: pressed scale is skipped when reduced motion is on; the root stack already disables transitions for reduced motion. Focus is shown on rows and controls; 44 px minimum touch targets; rows, chips and tabs expose accessibility role, label and state.

## 8. QA report

Environment: Linux VM, pnpm 9.12.0, live Supabase database from `.env`.

| Check | Result | Detail |
| --- | --- | --- |
| Type check (`pnpm run check`) | PASS | `tsc --noEmit`, exit 0 |
| Lint (`pnpm run lint`) | PASS | 0 errors; 8 warnings (all pre-existing) |
| Tests (`pnpm run test`) | PASS | 21 files, 167 tests, including `tests/search.test.ts` (17 tests: tag rules, ranking, history, routes, and real-database search, permissions and metadata) |
| Server build (`pnpm run build`) | PASS | `dist/index.js` |
| Web export (`pnpm run build:web`) | PASS | `web-build/search/{index,query,results,tags}.html` |
| HTTP smoke (production server on 3002) | PASS | `/api/health`, `/`, `/search/`, `/search/query`, `/search/results`, `/search/tags` return 200. `/search` returns 301 to `/search/`. |
| tRPC smoke | PASS | `search.meta`, `search.results` (query + include + exclude + type; 0.66 s), legacy `search.query` (0.17 s), `commons.search` (0.10 s) return 200 |
| Real result samples | PASS | `python` → 37 results across problems, resources, posts, lessons, projects, members; tag-only `technologies:python` returns matches; conflicting include+exclude resolves to exclude |
| Browser visual review | PASS | Preview browser on the signed-in preview URL. Landing, Dedicated Search, Tag Filter, Results, Results (empty) checked at phone 390 × 844 and desktop 1280 × 900, in light and dark mode. No horizontal overflow. Console shows only the expected 401 response for the guest auth check. |
| Dark mode | PASS | After the hydration fix (section 7a), page, cards, text, icons, chips and meta lines use the dark palette with readable contrast. |
| Android / small-screen visual and keyboard check | NOT TESTED | No emulator or device here. Layout is mobile-first with safe-area footer. Browser phone width 390 px was checked; real Android keyboard and gesture bar were not. |
| Figma prototype | BLOCKED | Read-only Figma connector, empty file. See section 2. |
| Docker build / image smoke | NOT RUN | Docker is not available in this environment (see `docs/PRODUCTION_READINESS_REPORT.md`). |

Unit coverage in `tests/search.test.ts`: unknown tag dropping, duplicate removal, disjoint sets, token-boundary keyword matching, Popular and A–Z sorting, scoring order, deduplication, history add/dedupe/cap/parse, route building, normalised results with counts, include/exclude behaviour on the live database, empty results and blank requests, private profiles excluded, real counts and popular terms, legacy query shape.

### 7a. Runtime fixes found during browser review

- **Guest auth check cleared the query cache** (`hooks/use-auth.ts`). On every direct page load, `AuthProvider` called `queryClient.clear()` after the guest status check. That wiped the in-flight search query, so landing, search, tags and results stayed on the loading skeleton forever. The cache is now cleared only when a signed-in user becomes signed out, or on explicit sign out.
- **Dark mode hydration mismatch** (`lib/theme-provider.tsx`). The static web HTML is exported in light theme. On a dark system the first client render used dark colours without patching the light inline styles left in the HTML, so parts of the screen stayed light (invisible title, white cards with white labels). The provider now starts hydration in light and switches to the resolved palette after hydration, so React updates every style.
- **Result meta line** (`components/search/parts.tsx`). Meta no longer wraps and drops a leading dot on mobile; the type label stays whole and the meta text truncates on one line.
- **Category chips on desktop** (`components/search/parts.tsx`, `app/search/results.tsx`). Chips wrap instead of hiding behind horizontal scroll on tablet/desktop, and align with the content edge.
- **Category browse grid** (`app/search/query.tsx`). Removed row stretching so the last card keeps normal width; the last row no longer fills the whole row on desktop.
- **Category error state** (`app/search/query.tsx`). On a metadata error, the screen now shows the error with retry instead of cards with false "0 items" counts.
- **Empty results** (`app/search/results.tsx`). Removed the duplicate "Only public profiles and published content are shown" note.
- **Cleanup**: removed unused exports and helpers (`contentLabelSafe`, `contentTypeIcon`, `CATEGORY_CHIPS`, `removeHistoryEntry`, `contentTypeOfTagKey`, `keywordSqlRegex`), shared one content-type list between client and server, and stopped exporting internal engine constants.

## 9. Changed files

- Deleted: `app/search.tsx` (old inline search screen)
- Added: `app/search/index.tsx` (Search Landing)
- Added: `app/search/query.tsx` (Dedicated Search)
- Added: `app/search/tags.tsx` (Find Content by Tags)
- Added: `app/search/results.tsx` (Search Results)
- Added: `components/search/parts.tsx` (search entry, header, highlighting, result row, category chips, selected tag chip, divider)
- Added: `lib/search-history.ts` (private history helpers + AsyncStorage)
- Added: `lib/search-config.ts` (client content types, route builders)
- Added: `server/search/taxonomy.ts` (tags, keywords, matching, sorting, sanitising)
- Added: `server/search/engine.ts` (providers, ranking, deduplication, metadata, permissions)
- Modified: `server/routers.ts` (new `search.results` and `search.meta`; public-channel fix in `search.query` and `commons.search`)
- Modified: `hooks/use-auth.ts` (clear the query cache only when a signed-in user signs out)
- Modified: `lib/theme-provider.tsx` (hydration-safe theme switch for static web export)
- Added: `tests/search.test.ts`
- Added: `docs/SEARCH_2_0.md` (this report)

## 10. Remaining limitations and follow-ups

1. Figma prototype must be built by a designer or an account with write access, using the handoff spec in section 2.
2. Check on a real Android device: fixed footer against navigation gestures and the keyboard opening, and tablet width 768 px (browser checks covered 390 px phone and 1280 px desktop).
3. Problems are about 15,000 rows. Tag filters use regular-expression scans on topic/category columns and take roughly 0.6 s with combined filters. Add indexes or a search column if traffic grows.
4. "Popular searches" is based on published content counts, not on tracked user queries. If real search analytics are wanted later, add a search log table with privacy review and a retention policy.
5. Results do not yet include bookmarks on result rows; the existing save APIs cover library books and saved Commons items only.
6. Legacy `search.query` is kept for compatibility; it can be removed once no client uses it.
7. A provider for courses/flashcard decks could be added later as another module in `PROVIDERS`; the UI already supports resource-style rows.
