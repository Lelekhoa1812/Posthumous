# ADR 0095: Keep the talk room honest while offline and after a search that could not run

Status: accepted (2026-12-28)

## Context

ADR 0080 already refused a new typed ask and hold-to-talk while the browser was offline. Hands-free could still listen and send a finished transcript. Starter, suggestion, and last-visit chips stayed tappable, then `ask()` returned without saying why. After “Open this story” failed, the sheet kept the excerpt and hid the error. After the stories could not be searched, the room offered Ask differently. After Ask differently, the earlier question stayed on screen after the rephrased ask was accepted.

## Decision

While the browser is offline, hands-free does not listen, the hands-free toggle is disabled, and starter, suggestion, last-visit, Ask again, and Try again controls do not start a new ask. If “Open this story” fails and the sheet already shows the cited excerpt, the error stays visible under that excerpt. When the committed abstain is the search-failed line, the room offers Ask again and does not offer Ask differently. Once a rephrased ask is accepted, or the listener starts again, the earlier-question notice is cleared.

## Consequences

- An offline listener is not recorded or sent a question from hands-free or a chip.
- A failed story open is said even when the cited excerpt is still on the sheet.
- A search that could not run can be asked again, instead of being treated as a true miss.
- The earlier-question notice does not stay after the rephrased ask has been accepted.
- Production is not deployed while the live site returns HTTP 402. Browser verification of the talk room was not run.
