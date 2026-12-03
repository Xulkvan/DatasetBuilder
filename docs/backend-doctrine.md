# Backend doctrine

What this file is: the engineering principles a backend implementer in this
repository works to, distilled from Apple's engineering material — API design
guidelines, the Platform Security guide, the privacy documentation and the
Swift-on-Server workgroup guides — plus the contract in `AGENTS.md`.

What this file is not: a rule that can override `AGENTS.md` §2 or §6, or a
licence to redesign a working subsystem. Those documents describe this product;
this one describes a standard of care.

Apple's material is written for Swift and for client platforms. The language
specifics (ARC, `Sendable`, Data Protection classes as an OS mechanism) do not
transfer. The principles do. Do not cargo-cult the API names.

## 1. Clarity at the point of use

Apple's first principle: an entity is *declared* once and *used* repeatedly, so
judge a design by how it reads where it is used, not where it is defined. And:
clarity beats brevity — brevity is a side effect, never the goal.

Applied to this codebase:

- **Name by role, not by type.** `load_project_for_user`, not `project_dict`.
  If a name repeats its type, the role is missing.
- **No abbreviations** beyond the universally established ones (`id`, `url`,
  `http`, `api`). An abbreviation is a term of art: if a reader has to search for
  it, it costs more than it saves.
- **Do not surprise an expert.** `GET` is safe and idempotent; `PUT` is
  idempotent; `409` means a state conflict; `400` means the request was
  malformed; `404` means the object does not exist. A handler that uses these
  differently is a bug even if the tests pass.
- **Document the invariant.** If a service accepts only normalised coordinates
  in the 640×640 letterbox space, or only a committed row, say so where the
  function is defined. Apple: use `Precondition`, `Postcondition`, `Invariant`
  in the doc comment.
- **If you cannot summarise it in one sentence, the design is wrong.** Apple says
  this about APIs and it is the fastest review test there is.
- **Document non-obvious cost.** A property that is not O(1) must say so. In this
  codebase that means: a helper that hits the database or the disk is never
  named like a field access.

<https://www.swift.org/documentation/api-design-guidelines/>

## 2. Purpose limitation and data minimisation

Apple's privacy documentation gives a definition precise enough to test code
against:

> Data is **collected** when it is transmitted off the device and stored in
> readable form for longer than it takes to service the request.

Two consequences:

1. **Retention is the decision point.** Before adding a column, a log field, an
   export key or a backup entry, answer: *what breaks if we do not store this?*
   No answer — do not store it.
2. **De-identify before storing, not after.** Apple's rule is that data counts as
   "linked to the user" unless the direct identifiers are stripped or the linkage
   broken **before** collection. A column you plan to anonymise later is a
   column that will leak in a backup first.

Also from the same source: every retained data type has a **stated purpose**, and
the purpose is narrow. An audit log exists to answer "who changed what"; it is
not a place to accumulate whatever else was in scope at the time.

<https://developer.apple.com/app-store/app-privacy-details/>
<https://www.apple.com/privacy/>

## 3. Layered security and mediated access

The Platform Security guide is organised as layers — hardware, system,
encryption and Data Protection, app, services — and its recurring idea is that no
single layer is trusted to be sufficient, and that **access to user data is
mediated**, not granted directly.

Applied here:

- **Secure by default.** A new endpoint is denied until something grants it. A
  new setting is the safe value until someone changes it.
- **Fail closed.** If the permission check errors, the answer is "no". If the
  signature does not verify, the answer is "no". If the parser cannot read the
  body, that is an error, not an empty object. `security.py` and
  `services/route_permissions.py` already encode this; do not add a path around
  them because it is faster.
- **Defence in depth.** The router checks, the service checks, the database
  constraint holds. One of them will be wrong one day.
- **Keys never sit beside the ciphertext.** A secret in the same directory, the
  same dump or the same log as the data it protects is not protected.
- **Do not write your own crypto.** Use `argon2-cffi`, `cryptography`, and the
  standard library's `secrets` for tokens. A hand-rolled comparison is a timing
  oracle.
- **Least privilege for outbound calls.** SSRF protection (ADR-0005, ADR-0007,
  ADR-0013) is not an obstacle to work around; it is the feature.

<https://support.apple.com/guide/security/welcome/web>

## 4. Concurrency and shared state

Swift on Server's core safety idea: a value that crosses a task boundary must be
safe to share, and the type system is expected to prove it. We have no such
compiler, so the discipline is manual:

- **If it is shared, it is a race until proven otherwise.** Module-level mutable
  state, a cached client, a counter, a "current project" — all of them.
- **Never block the request path.** Model inference, re-encoding, thumbnail
  generation, large imports and exports belong in the existing job/thread
  infrastructure. A blocking call inside a handler stalls every other request.
- **Batch, then commit.** Chunked writes of 500, commit before deleting files
  (`AGENTS.md` §6). A partial write must be recoverable, not half-committed.
- **Make repeats safe.** A retried `POST` that creates a second row is a data
  bug. Prefer an explicit revision or idempotency check over hoping the client
  does not retry. `test_save_race_atomic.py` and `test_save_concurrent.py` exist
  because this has already gone wrong once.
- **Every wait has a timeout.** HTTP calls, locks, queues, subprocesses. An
  unbounded wait is an outage waiting for a trigger.

<https://www.swift.org/documentation/server/>

## 5. Non-determinism is a defect

Apple argues against runtime behaviour that makes performance unpredictable,
because unpredictable performance masks real problems. The transferable rule:

- No unbounded work in a request: no "load all rows and filter in Python", no
  `IN (...)` over an entire project, no recursive walk without a depth limit.
- Every batch has a stated size. Every queue has a stated bound. Every retry has
  a stated count.
- If a code path's cost depends on the size of the dataset, say so in the
  docstring and enforce a ceiling.

## 6. Observability

- **Levels mean something.** `debug` for development detail, `info` for a state
  change worth reconstructing later, `warning` for something survived,
  `error` for something that needs a human. Everything at `info` is the same as
  nothing at `info`.
- **Structured, not concatenated.** `logger.info("import finished", extra={...})`
  — not an f-string that a log processor has to re-parse.
- **No PII, no secrets, no tokens, no absolute paths** in a log line, a metric
  label, an error response or an export. This is the operational half of §2.
- **An error response is not a debug channel.** It names the failure in terms the
  caller can act on, and never contains a stack trace, a SQL fragment or a
  filesystem path.
- **No `print`.** `logger` / `log_status`, as `AGENTS.md` §11 requires.

## 7. Craft: tests are the contract

- A test asserts **behaviour**, and its name says which behaviour. `test_ssrf.py`
  is a specification, not a smoke test.
- **A fix without a reproduction is a guess.** Write the failing test first, or
  explain in the report why the behaviour cannot be tested.
- **Never weaken a test, loosen a contract or touch `--write-baseline`** to make a
  finding disappear. That is a `P0` in itself.
- A contract test changes only when the owner has decided the contract changes,
  and the change carries a comment naming that decision and its date.

## 8. What outranks this file

In order:

1. `AGENTS.md` §2 golden contracts — letterbox 640×640 with fill `(114,114,114)`,
   normalised annotation space, `original_*` as metadata only, export
   `scale/pad_x/pad_y`, additive migrations, commit-then-delete, fail-closed
   security, offline-first.
2. `AGENTS.md` §6 backend rules.
3. The accepted ADRs in `docs/adr/`.
4. This file.

When a task appears to require breaking 1 or 2, stop and ask. Do not write an ADR
to legalise a shortcut.

## 9. Sources

- Swift API Design Guidelines — <https://www.swift.org/documentation/api-design-guidelines/>
- Swift on Server — <https://www.swift.org/documentation/server/>
- Swift on Server guides — <https://www.swift.org/documentation/server/guides/>
- Apple Platform Security — <https://support.apple.com/guide/security/welcome/web>
- App privacy details — <https://developer.apple.com/app-store/app-privacy-details/>
- Apple privacy overview — <https://www.apple.com/privacy/>
