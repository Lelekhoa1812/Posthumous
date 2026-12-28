# ADR 0099: Keep unmarked Vietnamese retrieval, copy a letter header and signature, and keep the talk room honest after a drop

Status: accepted (2026-12-28)

## Context

After T152–T155, two auditors found remaining gaps. Unmarked Vietnamese such as `Me cuoi chong vao ngay nao the?` was retrieved as English, so lexical search stripped `me` and `the`. xl-15 asks which city a 2014 letter was written from and who signed it; the planner was still told to copy one exact sentence, and a dated letter header was licensed only for order questions. While offline, hands-free could still say the microphone was starting. After a drop, the status line said Try again while the control was Ask again. A saved conversation omitted the New conversation divider.

## Decision

If a question has no Vietnamese marks and its coarse text language is Vietnamese, retrieval treats it as Vietnamese. Planner prompt v28 copies a dated letter header and the signature line when the question asks which city a letter was written from or who signed it. The abstain recheck and the unrelated-quote repair use the same rule. A judge `unrelated` verdict with copied `states` still drops the line. While the browser is offline, the hands-free indicator stays off. After a drop, the status line names Ask again. A saved conversation writes the New conversation divider.

## Consequences

- Unmarked Vietnamese questions keep Vietnamese lexical search.
- A letter-city or signature question can keep the header and signature.
- Offline hands-free no longer says the microphone is starting.
- After a drop, the status line matches the Ask again control.
- A saved file keeps the same New conversation divider the room shows.
- Production is not deployed while the live site returns HTTP 402. Pair56 measures `3c79d06`. A later side-by-side VI run against live `433e387` is still required before deploy. Opening the whole original source was not changed.
