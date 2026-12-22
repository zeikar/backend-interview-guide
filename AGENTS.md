# AGENTS.md

This repository is a Korean backend interview guide organized as Markdown content under `database/`, `data-platform/`, `cloud/`, `programming/`, and `system-design/`.

`.codex/` may point to `.claude/`. Treat them as the same local guidance set for this project.

## Project Rules

- Preserve the existing category structure and Markdown style.
- Keep each category `README.md` as the index for documents in that directory.
- Do not add broken links to README files. If a topic is not written yet, list it as planned instead of linking a missing file.
- Every content `.md` file must start with YAML front matter (`title`, `description`, `parent`, `nav_order`). Category READMEs additionally require `has_children`, `has_toc`, and `permalink`. See `style-guide.md` for the full template.
- Prefer the repo-local checker at `scripts/check_markdown_links.py` after markdown edits that touch headings, anchors, or links.
- After editing `assets/js/search-utils.js`, run `node --test tests/search-utils.test.js` to verify search logic.
- Preview the site locally with `bundle install` (once, after `bundle config set --local path vendor/bundle`) and `bundle exec jekyll serve`, then open `http://localhost:4000/backend-interview-guide/`. The `Gemfile` pins the versions GitHub Pages uses. The build needs a UTF-8 locale because the styles use Korean heading IDs.

## Site Design

- Page colors live in `_sass/color_schemes/guide.scss`; `_sass/custom/custom.scss` reuses them and adds the marker red, code, search highlight, and control border colors. GitHub Pages compiles them with Ruby Sass 3.7, so avoid newer Sass features such as `@use` and `math.div`.
- The red marker hook means "a follow-up question". `assets/js/guide.js` adds it to a paragraph or list item that opens with a quoted question, unless the paragraph comes right after a heading. The quote must end in `?` or `.` inside the quotation marks; one ending in `겠습니다.` is a candidate's answer and is skipped. Keep red for this only.
- The styles rely on the document structure: an article's `## 목차` must be followed directly by its list and a `---`, since wide screens move that list to the right rail. On the home page and category pages, the `## 목차` list is the page's main navigation.
- Root `README.md` is both the GitHub front page and the site's home page, so check a change to it in both.
- `_includes/components/nav/links.html` and `_includes/components/header.html` override just-the-docs v0.10.1. Compare them with the theme when bumping `remote_theme`.

## Writing Tips

- Keep guide tone direct and instructional. Prefer "how to explain this in an interview" over review-style wording such as "부정확합니다", "위험합니다", or "곤란합니다".
- Keep product and technology names in their canonical form: `MongoDB`, `Redis`, `Kubernetes`, `JavaScript`, `Go`, `gRPC`. Use Korean + English pairing mainly for general concepts such as `캐싱 (Caching)` or `서비스 메시 (Service Mesh)`.
- Avoid overly translated product names such as `몽고DB` or `레디스` unless the project already uses that form consistently.
- When softening absolute claims, rewrite the sentence as guidance instead of meta commentary. Prefer "워크로드와 구성에 따라 달라진다" over "그 설명은 틀릴 수 있다".
- Favor natural Korean over leftover English phrasing in body text. Replace fragments like `lightweight mechanism` with a Korean explanation unless the English term itself is the concept being taught.
- When researching factual claims, prefer official documentation first. For behavior, guarantees, pricing, limits, or architecture details that may drift over time, verify with primary sources and add footnotes in `## 참고 자료`.
- Use citations selectively for the parts that actually need verification. General explanation does not need a footnote on every sentence, but corrected or potentially contentious claims should be traceable to an official source.
- Keep depth at interview level: what a candidate says in a 2–3 minute answer plus the likely follow-up. Add a version-specific fact only when it changes the answer to a common question (e.g. Kafka KRaft, Python free-threading). Skip patch-level changes, "latest version is X" numbers, exact release dates, and claims that cannot be confirmed in a primary source — they rot fast and pull the document toward release notes. Reviewers should not flag missing trivia of this kind as Critical.

## Dynamic Discovery

Agents and skills must not hardcode category names (`database`, `cloud`, etc.). Instead, discover the project structure at runtime:
1. Read root `README.md` → extract category directory links from `## 목차`
2. Read each category `README.md` → extract document lists
3. Use `Glob("*/README.md")` to find category directories (exclude `.claude/`, `_workspace/`, `scripts/`)

This ensures the harness works correctly when categories are added, renamed, or removed.

When scanning multiple documents (listing, comparing, or validating), read only the front matter first (`Read` with `limit: 10`) instead of loading entire files. Full reads are only needed when reviewing or editing the body content.

## Category Boundary Rules

- Do not reorganize directories only because similar keywords appear in multiple categories.
- When a document does move to another category, keep its old URL alive with `redirect_from` in the front matter (`jekyll-redirect-from` is enabled), and rewrite every relative link that pointed to it.
- Keep overlapping topics when the interview angle is different, and make that angle explicit near the top of the document.
- Treat `system-design/` as the design-decision layer: why, when, and what tradeoff to choose.
- Treat `database/`, `cloud/`, and other domain categories as the implementation/operations layer: how to build it, what to operate, and what can go wrong.
- When two documents touch the same keyword across categories, add cross-links so they read as a depth hierarchy rather than duplicate content.
- Only consider merging or restructuring when the body content substantially overlaps, not just because the title or keyword is similar.

## Skill Routing

- `interview-guide`: use for multi-step content work or broad repo-wide review.
- `content-generation`: use for writing a new document or expanding an existing one.
- `content-review`: use for technical accuracy, interview quality, and style review.
- `consistency-check`: use for README/index cleanup, broken links, and structure checks.
- When spawning sub-agents for this repository, prefer the latest strongest frontier model available unless the user explicitly asks for a smaller/faster model.

After any markdown edit that touches headings, anchors, or links, run `python3 scripts/check_markdown_links.py` to verify structural integrity.
