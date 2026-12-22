# Learnings

Short notes from ADLC cycles. Add what will help the next task; drop what the code already says.

## Coach chat streaming (web/src/pages/CoachChat.tsx)

- Every SSE delta calls `setPending`, which re-renders the whole page. Anything that re-parses Markdown on each render gets expensive fast: history stays cheap only because `Answer` is `memo` keyed on the text string. Keep new per-message UI behind `memo` too.
- Auto-scroll must follow scroll *direction*, not just distance from the bottom (`nextPinned` in `chatScroll.ts`). Our own `scrollIntoView` queues a scroll event, and if the thread grows before it is handled the distance looks like "the user scrolled up". Unpin only when `scrollTop` decreases.
- Live tool pills and saved ones must be built the same way (both use a `Set` of names), otherwise the count changes when the stream hands off to the saved message.
- Known and not fixed: partial Markdown changes shape mid-stream. With real `react-markdown` + `remark-gfm`, `"Intro:\n-"` renders as an `<h2>` (setext heading) and flips to `<p>` + `<ul>` once the first item arrives. Unclosed `**`, tables and code fences do similar things. Healing partial Markdown for the pending text only is the next step if the flicker persists.
- Known and not fixed: the pending-to-saved handoff remounts the bubble and replays the `.tool-pill` animation. Unverified in a browser.
- Known and not fixed: after a stream error the composer stays locked (`running = !!pending || …` and `pending` is kept on error), so the comment "stays visible until the next message" describes something that cannot happen. `pending` is also not keyed by conversation, so switching chats mid-stream shows the pending bubble in the other one.

## Testing the chat without new dependencies

- There is no Testing Library. `web/src/pages/CoachChat.test.tsx` renders with `createRoot` + `act` from `react`, `MemoryRouter` at `/coach?c=1` and a `QueryClientProvider` with `retry: false`. It mocks `../api` (`streamChat` captures `onEvent` and returns a deferred promise) and `react-markdown` (a per-text render counter).
- Set `IS_REACT_ACT_ENVIRONMENT` through a cast: `tsc -b` type-checks tests.
- jsdom has no layout, so tests stub `scrollHeight`, `clientHeight` and `scrollTop` on `.chat-scroll` and spy on `scrollIntoView`. They prove render counts and scroll logic, not that a flicker is gone. Check streaming in a browser (:5173 and a build on :8000) with a long chat and a reply that has a table, a list and bold text.

## Tooling

- `npm run build` runs `tsc -b`, which rewrites the tracked `web/tsconfig.tsbuildinfo`. Restore it with `git checkout -- web/tsconfig.tsbuildinfo` before committing.
