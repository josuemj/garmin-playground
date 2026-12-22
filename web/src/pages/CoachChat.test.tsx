import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, streamChat, type ChatEvent, type ChatMessage } from "../api";
import CoachChat from "./CoachChat";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({ mdRenders: new Map<string, number>() }));

// Stand-in for react-markdown: still renders the text, and counts how many times each text was rendered.
vi.mock("react-markdown", () => ({
  default: ({ children }: { children: string }) => {
    h.mdRenders.set(children, (h.mdRenders.get(children) ?? 0) + 1);
    return <div data-md>{children}</div>;
  },
}));

vi.mock("../api", () => ({
  api: { conversations: vi.fn(), chatMessages: vi.fn(), createConversation: vi.fn(), renameConversation: vi.fn(), deleteConversation: vi.fn() },
  streamChat: vi.fn(),
  uploadFile: vi.fn(),
}));

type Stream = { onEvent: (e: ChatEvent) => void; end: () => void };

const msg = (id: number, role: ChatMessage["role"], text: string, tools: string[] = []): ChatMessage => ({ id, role, text, tools, created_at: null });
const HISTORY = [msg(1, "assistant", "History one"), msg(2, "assistant", "History two")];

const streams: Stream[] = []; // one entry per streamChat call
const server = { messages: [] as ChatMessage[] }; // what GET /messages returns
let scrollIntoView: ReturnType<typeof vi.fn>;
let container: HTMLDivElement;
let root: Root;
let qc: QueryClient;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
// Lets queued work (query notifications, any deferred scroll) land inside act().
const settle = (ms = 30) => act(async () => { await sleep(ms); });
async function waitFor(cond: () => boolean, what: string) {
  for (let i = 0; i < 200; i++) {
    if (cond()) return;
    await settle(5);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

/** jsdom has no layout: give the scroll container fixed metrics and record what the code does to scrollTop. */
function stubScrollMetrics(el: HTMLElement, init: { scrollHeight: number; clientHeight: number; scrollTop: number }) {
  const m = { ...init };
  const writes: number[] = [];
  Object.defineProperty(el, "scrollHeight", { configurable: true, get: () => m.scrollHeight });
  Object.defineProperty(el, "clientHeight", { configurable: true, get: () => m.clientHeight });
  Object.defineProperty(el, "scrollTop", { configurable: true, get: () => m.scrollTop, set: (v: number) => { writes.push(v); m.scrollTop = v; } });
  return {
    m,
    /** The user drags the scrollbar (not recorded as a write by the app) and the browser fires `scroll`. */
    async userScrollTo(top: number) {
      m.scrollTop = top;
      await act(async () => { el.dispatchEvent(new Event("scroll")); });
    },
    /** Forget scroll calls made so far. */
    mark() { scrollIntoView.mockClear(); writes.length = 0; },
    /** Scrolls to the bottom requested since mark(): scrollIntoView, or scrollTop set to the max offset. */
    toBottomRequests() { return scrollIntoView.mock.calls.length + writes.filter((v) => v >= m.scrollHeight - m.clientHeight).length; },
  };
}

async function mount(history: ChatMessage[]) {
  server.messages = history;
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/coach?c=1"]}><CoachChat /></MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await waitFor(() => vi.mocked(api.chatMessages).mock.calls.length > 0 && container.querySelectorAll(".msg").length === history.length, "history to load");
  await settle();
  const scrollEl = container.querySelector<HTMLElement>(".chat-scroll");
  if (!scrollEl) throw new Error(".chat-scroll not found");
  const scroll = stubScrollMetrics(scrollEl, { scrollHeight: 2000, clientHeight: 500, scrollTop: 1500 }); // at the bottom
  const textarea = container.querySelector("textarea")!;

  async function type(text: string) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, text);
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  const pressEnter = () => act(async () => { textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); });

  return {
    scroll,
    async send(text: string) { await type(text); await pressEnter(); },
    emit: (e: ChatEvent, stream = 0) => act(async () => { streams[stream].onEvent(e); }),
    end: (stream = 0) => act(async () => { streams[stream].end(); }),
    pills: () => container.querySelectorAll(".tool-pill").length,
    text: () => container.textContent ?? "",
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  h.mdRenders.clear();
  streams.length = 0;
  vi.mocked(api.conversations).mockResolvedValue([{ id: 1, title: "Plan", updated_at: null }]);
  vi.mocked(api.chatMessages).mockImplementation(async () => ({ running: false, messages: server.messages }));
  vi.mocked(streamChat).mockImplementation((_id, _message, onEvent) => new Promise<void>((end) => { streams.push({ onEvent, end }); }));
  scrollIntoView = vi.fn();
  Element.prototype.scrollIntoView = scrollIntoView as unknown as Element["scrollIntoView"];
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })));
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
  qc.clear();
  vi.unstubAllGlobals();
});

describe("CoachChat streaming", () => {
  // Fails before the fix: every delta re-renders every Bubble, so each history Markdown re-renders once per delta.
  it("does not re-render history messages on each text delta", async () => {
    const t = await mount(HISTORY);
    const historyRenders = () => Object.fromEntries(HISTORY.map((m) => [m.text, h.mdRenders.get(m.text) ?? 0]));
    expect(Object.values(historyRenders()).every((n) => n >= 1)).toBe(true); // the mock does render history

    await t.send("hello");
    await settle();
    const baseline = historyRenders();

    for (const delta of ["Hel", "lo ", "wor", "ld ", "!"]) await t.emit({ type: "text", delta });

    expect(t.text()).toContain("Hello world !"); // the pending answer did render
    expect(historyRenders()).toEqual(baseline);
  });

  // Fails before the fix: the effect on pending.text scrolls on every delta, wherever the user is.
  it("does not scroll to the bottom for a delta when the user has scrolled up", async () => {
    const t = await mount(HISTORY);
    await t.send("hello");
    await settle();
    await t.scroll.userScrollTo(300); // 2000 - 300 - 500 = 1200px from the bottom
    t.scroll.mark();

    await t.emit({ type: "text", delta: "Hello" });
    await settle();

    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(t.scroll.m.scrollTop).toBe(300);
  });

  // Passes today (regression guard): following the stream while at the bottom must keep working.
  it("scrolls to the bottom for a delta when the user is at the bottom", async () => {
    const t = await mount(HISTORY);
    await t.send("hello");
    await settle();
    await t.scroll.userScrollTo(1500); // 2000 - 1500 - 500 = 0px from the bottom
    t.scroll.mark();

    await t.emit({ type: "text", delta: "Hello" });
    await settle();

    expect(t.scroll.toBottomRequests()).toBeGreaterThan(0);
  });

  // Extra guard, passes today: after scrolling up and back down to the bottom, following resumes.
  it("resumes following the stream once the user returns to the bottom", async () => {
    const t = await mount(HISTORY);
    await t.send("hello");
    await settle();
    await t.scroll.userScrollTo(300);
    await t.emit({ type: "text", delta: "Hel" });
    await t.scroll.userScrollTo(1500);
    t.scroll.mark();

    await t.emit({ type: "text", delta: "lo" });
    await settle();

    expect(t.scroll.toBottomRequests()).toBeGreaterThan(0);
  });

  // Passes today (regression guard). It cannot fail for the right reason before the fix, because there is no pin to re-arm yet:
  // today every send scrolls. It protects the re-arm once the pin exists.
  it("sending a message scrolls to the bottom even if the user had scrolled up", async () => {
    const t = await mount(HISTORY);
    await t.scroll.userScrollTo(300);
    t.scroll.mark();

    await t.send("next question");
    await settle();

    expect(t.scroll.toBottomRequests()).toBeGreaterThan(0);
  });

  // Fails before the fix: live pills are not de-duplicated, the persisted ones are ([...new Set(m.tools)]).
  it("shows the same number of tool pills while streaming and after the handoff to the saved message", async () => {
    const t = await mount([]);
    await t.send("hello");
    await t.emit({ type: "tool", name: "get_activities", status: "start" });
    await t.emit({ type: "tool", name: "get_activities", status: "start" });
    await t.emit({ type: "text", delta: "Live answer" });
    const during = t.pills();

    // The backend stores the turn when the stream ends; the same tool called twice is saved as [a, a].
    // The saved text differs from the live text only so the test can tell when the pending bubble is gone.
    server.messages = [msg(1, "user", "hello"), msg(2, "assistant", "Saved answer", ["get_activities", "get_activities"])];
    await t.end();
    await waitFor(() => t.text().includes("Saved answer") && !t.text().includes("Live answer"), "stream end handoff");
    const after = t.pills();

    expect(after, "pills of the saved message").toBe(1);
    expect(during, "pills while streaming").toBe(after);
  });

  // Passes today (regression guard).
  it("ignores Enter while a response is streaming", async () => {
    const t = await mount(HISTORY);
    await t.send("first");
    expect(streamChat).toHaveBeenCalledTimes(1);

    await t.send("second");
    await settle();

    expect(streamChat).toHaveBeenCalledTimes(1);
  });
});

describe("CoachChat stick-to-bottom robustness", () => {
  // Fails before the fix: the handler unpins from distance alone. Our own programmatic scroll queues a `scroll` event
  // that is read after the next content growth, so it reports the old scrollTop against a taller thread (100px "away").
  // That is not the user scrolling up: scrollTop did not decrease.
  it("keeps following when a stale scroll event arrives after the thread grew", async () => {
    const t = await mount(HISTORY);
    await t.send("hello");
    await settle();
    await t.scroll.userScrollTo(1500); // at the bottom, pinned
    t.scroll.mark();
    await t.emit({ type: "text", delta: "Hel" });
    await settle();
    expect(t.scroll.toBottomRequests(), "first delta follows").toBeGreaterThan(0);

    const landedAt = t.scroll.m.scrollHeight - t.scroll.m.clientHeight; // where our scroll put us: the old bottom
    t.scroll.m.scrollHeight += 100; // the thread grew after that scroll
    await t.scroll.userScrollTo(landedAt); // the queued event: scrollTop unchanged (not a decrease), now 100px from the bottom
    t.scroll.mark();

    await t.emit({ type: "text", delta: "lo" });
    await settle();

    expect(t.scroll.toBottomRequests(), "delta after the stale scroll event").toBeGreaterThan(0);
  });

  // Passes today (regression guard): opening another conversation starts at the bottom, whatever the previous scroll.
  it("scrolls to the bottom when another conversation is opened after scrolling up", async () => {
    const other = [msg(11, "assistant", "Other one"), msg(12, "assistant", "Other two"), msg(13, "assistant", "Other three")];
    vi.mocked(api.conversations).mockResolvedValue([{ id: 1, title: "Plan one", updated_at: null }, { id: 2, title: "Plan two", updated_at: null }]);
    vi.mocked(api.chatMessages).mockImplementation(async (id) => ({ running: false, messages: id === 2 ? other : HISTORY }));
    const t = await mount(HISTORY);
    await t.scroll.userScrollTo(300); // scrolled up in conversation 1
    t.scroll.mark();

    const open = [...container.querySelectorAll<HTMLButtonElement>(".conv-title")].find((b) => b.textContent === "Plan two");
    if (!open) throw new Error("conversation 2 not listed in the sidebar");
    await act(async () => { open.click(); }); // setSp({ c: "2" })
    await waitFor(() => t.text().includes("Other three"), "conversation 2 to load");
    await settle();

    expect(t.scroll.toBottomRequests()).toBeGreaterThan(0);
  });

  // Passes today (regression guard): checks the threshold passed at the call site (80px), which the pure
  // nearBottom tests cannot see. The scroll-up test uses 1200px away, the at-bottom test 0px.
  it("keeps following while the user is a little above the bottom (50px)", async () => {
    const t = await mount(HISTORY);
    await t.send("hello");
    await settle();
    await t.scroll.userScrollTo(1450); // 2000 - 1450 - 500 = 50px from the bottom
    t.scroll.mark();

    await t.emit({ type: "text", delta: "Hello" });
    await settle();

    expect(t.scroll.toBottomRequests()).toBeGreaterThan(0);
  });
});
