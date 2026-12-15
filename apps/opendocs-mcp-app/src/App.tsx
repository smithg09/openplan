import React from 'react';
import { App as McpApp, applyDocumentTheme, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';
import { SelectionToolbar, CommentPopover, SuggestionPopover } from '@openplan/toolbar';
import { TopBar, SlidePanel, RailHeader, Icon } from '@openplan/chrome';
import type { RailFilter } from '@openplan/chrome';
// Reused as-is from opendocs-ui: no second UI to keep in step.
import { AnchoredRail, type RailItem } from '../../opendocs-ui/src/components/AnchoredRail';
import { buildThreads, threadToAnnotation } from '../../opendocs-ui/src/adapt';
import type { ApiAnchor, ApiComment } from '../../opendocs-ui/src/api';

interface Wire {
  id: string; root?: string; anchor?: ApiAnchor; body: string; type?: ApiComment['type'];
  suggestion?: string; author?: string; status: 'open' | 'resolved'; version?: string; createdAt: string;
}
interface DocView { doc: string; title: string; version: number; versionId: string; html: string; comments: Wire[] }
type Rect = { top: number; left: number; width: number; height: number };
type Composer = null | 'comment' | 'question' | 'suggestion';

const toApi = (c: Wire): ApiComment => ({
  id: c.id, anchor: c.anchor, body: c.body, type: c.type, suggestion: c.suggestion, author: c.author,
  createdOnVersionId: c.version ?? '', rootCommentId: c.root || undefined, status: c.status, createdAt: c.createdAt,
});

const app = new McpApp({ name: 'opendocs', version: '1.0.0' }, { availableDisplayModes: ['inline', 'fullscreen'] });
const structured = (r: { structuredContent?: unknown }) => r.structuredContent as DocView | undefined;

export default function App() {
  const [view, setView] = React.useState<DocView | null>(null);
  const [mode, setMode] = React.useState<'inline' | 'fullscreen' | 'pip'>('inline');
  const [canFull, setCanFull] = React.useState(false);
  const [railOpen, setRailOpen] = React.useState(false);
  const [filter, setFilter] = React.useState<RailFilter>('all');
  const [sel, setSel] = React.useState<{ anchor: ApiAnchor; rect: Rect } | null>(null);
  const [composer, setComposer] = React.useState<Composer>(null);
  const [focusId, setFocusId] = React.useState<string | null>(null);
  const [orphans, setOrphans] = React.useState<Set<string>>(new Set());
  const [layout, setLayout] = React.useState({ scrollTop: 0, scrollHeight: 0, anchors: {} as Record<string, number> });
  const [sent, setSent] = React.useState<Set<string>>(new Set());
  const [status, setStatus] = React.useState('');
  const [newer, setNewer] = React.useState<DocView | null>(null);
  const [theme, setTheme] = React.useState<'dark' | 'light'>('dark');

  const frameRef = React.useRef<HTMLIFrameElement>(null);
  const paneRef = React.useRef<HTMLDivElement>(null);
  const viewRef = React.useRef(view); viewRef.current = view;
  const themeRef = React.useRef(theme); themeRef.current = theme;
  const composerRef = React.useRef(composer); composerRef.current = composer;
  const commentsRef = React.useRef<ApiComment[]>([]);

  const post = React.useCallback((m: unknown) => frameRef.current?.contentWindow?.postMessage(m, '*'), []);
  const comments = React.useMemo(() => (view?.comments ?? []).map(toApi), [view]);
  commentsRef.current = comments;

  const repaint = React.useCallback((list: ApiComment[]) => {
    post({ type: 'opendocs:paint', anchors: list.filter((c) => !c.rootCommentId && c.anchor).map((c) => ({ id: c.id, anchor: c.anchor, status: c.status, type: c.type ?? 'comment' })) });
  }, [post]);
  React.useEffect(() => repaint(comments), [comments, repaint]);

  // ── host wiring ──────────────────────────────────────────────────────────
  React.useEffect(() => {
    const applyHost = (ctx: NonNullable<ReturnType<typeof app.getHostContext>>) => {
      if (ctx.theme) {
        applyDocumentTheme(ctx.theme);
        document.documentElement.setAttribute('data-theme', ctx.theme === 'light' ? 'light' : '');
        setTheme(ctx.theme);
        post({ type: 'opendocs:theme', theme: ctx.theme });
      }
      if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
      if (ctx.displayMode) setMode(ctx.displayMode as 'inline' | 'fullscreen' | 'pip');
      setCanFull(!!ctx.availableDisplayModes?.includes('fullscreen'));
    };
    app.ontoolresult = (r) => { const v = structured(r); if (v?.html) { setView(v); setNewer(null); setSel(null); setOrphans(new Set()); } };
    app.onhostcontextchanged = applyHost;
    void app.connect().then(() => applyHost(app.getHostContext() ?? {}));
  }, [post]);

  React.useEffect(() => {
    document.documentElement.classList.toggle('is-inline', mode === 'inline');
    setRailOpen(mode !== 'inline');
  }, [mode]);

  const call = React.useCallback(async (name: string, args: Record<string, unknown>) => {
    const r = await app.callServerTool({ name, arguments: args });
    if (r.isError) throw new Error((r.content?.[0] as { text?: string } | undefined)?.text ?? 'request failed');
    return r;
  }, []);

  const refresh = React.useCallback(async (): Promise<DocView | null> => {
    const v = viewRef.current;
    if (!v) return null;
    return structured(await call('get_doc', { doc: v.doc, version: '' })) ?? null;
  }, [call]);

  // No push to a view: poll while visible. A new version waits for a click; comments merge in place.
  React.useEffect(() => {
    if (!view) return;
    const t = window.setInterval(async () => {
      if (document.hidden) return;
      try {
        const latest = await refresh();
        const cur = viewRef.current;
        if (!latest || !cur) return;
        if (latest.versionId !== cur.versionId) setNewer(latest);
        else if (JSON.stringify(latest.comments) !== JSON.stringify(cur.comments)) setView({ ...cur, comments: latest.comments });
      } catch { /* transient; try again */ }
    }, 4000);
    return () => window.clearInterval(t);
  }, [view?.doc, view?.versionId, refresh]);

  // ── bridge messages from the sandboxed document ──────────────────────────
  React.useEffect(() => {
    const on = (ev: MessageEvent) => {
      if (ev.source !== frameRef.current?.contentWindow) return;
      const m = ev.data;
      if (!m || typeof m.type !== 'string') return;
      if (m.type === 'opendocs:ready') { post({ type: 'opendocs:theme', theme: themeRef.current }); repaint(commentsRef.current); }
      else if (m.type === 'opendocs:selection') setSel({ anchor: m.anchor, rect: m.rect });
      else if (m.type === 'opendocs:selection-cleared') { if (!composerRef.current) setSel(null); }
      else if (m.type === 'opendocs:placements') setOrphans(new Set((m.placements as { id: string; found: boolean }[]).filter((p) => !p.found).map((p) => p.id)));
      else if (m.type === 'opendocs:activate') { setFocusId(m.id); setRailOpen(true); }
      else if (m.type === 'opendocs:scroll') setLayout((l) => (l.scrollTop === m.scrollTop ? l : { ...l, scrollTop: m.scrollTop }));
      else if (m.type === 'opendocs:layout') setLayout({ scrollTop: m.scrollTop, scrollHeight: m.scrollHeight, anchors: m.anchors });
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, [post, repaint]);

  // ── comment actions (persisted on the server) ────────────────────────────
  const sync = React.useCallback(async () => {
    const latest = await refresh();
    const cur = viewRef.current;
    if (latest && cur) setView({ ...cur, comments: latest.comments });
  }, [refresh]);

  const add = async (a: { type: NonNullable<ApiComment['type']>; body: string; suggestion?: string }) => {
    if (!sel || !view) return;
    try {
      await call('add_comment', { doc: view.doc, anchor: sel.anchor, body: a.body, type: a.type, suggestion: a.suggestion, author: 'You' });
      setSel(null); setComposer(null); setRailOpen(true);
      await sync();
    } catch (e) { setStatus(String((e as Error).message)); }
  };
  const onToolbar = (type: string, meta?: { emoji?: string }) => {
    if (type === 'comment' || type === 'question' || type === 'suggestion') setComposer(type);
    else if (type === 'deletion') void add({ type: 'deletion', body: '' });
    else if (type === 'emoji' && meta?.emoji) void add({ type: 'emoji', body: meta.emoji });
  };
  const resolve = async (id: string) => {
    const c = comments.find((x) => x.id === id);
    if (!c || !view) return;
    await call('set_comment_status', { doc: view.doc, comment: id, status: c.status === 'resolved' ? 'open' : 'resolved' });
    await sync();
  };
  const reply = async (id: string, body: string) => {
    if (!view) return;
    await call('add_comment', { doc: view.doc, root: id, body, author: 'You' });
    await sync();
  };

  // "Send to Claude": ids go to the model quietly, the words go to the chat.
  const unsent = comments.filter((c) => !c.rootCommentId && c.status === 'open' && !sent.has(c.id));
  const send = async () => {
    if (!view || !unsent.length) return;
    setStatus('Sending…');
    try {
      await app.updateModelContext({ structuredContent: { doc: view.doc, version: view.version, comments: unsent.map((c) => ({ id: c.id, quote: c.anchor?.quote, text: c.body, type: c.type })) } });
      const lines = unsent.map((c) => `On "${c.anchor?.quote ?? ''}": ${c.body || c.type}`);
      const r = await app.sendMessage({ role: 'user', content: [{ type: 'text', text: `Comments on "${view.title}" (document ${view.doc}):\n${lines.join('\n')}` }] });
      if (r.isError) throw new Error('The host did not take the message');
      setSent((s) => new Set([...s, ...unsent.map((c) => c.id)]));
      setStatus('Sent. A new version appears here when Claude saves it.');
    } catch (e) { setStatus(`Could not send: ${(e as Error).message}`); }
  };

  // ── render ───────────────────────────────────────────────────────────────
  if (!view) return <div className="op-loading-center"><div className="op-spinner" /></div>;

  const threads = buildThreads(comments);
  const openCount = threads.filter((t) => t.root.status !== 'resolved').length;
  const counts = { all: threads.length, open: openCount, resolved: threads.length - openCount };
  const shown = threads.filter((t) => (filter === 'all' ? true : filter === 'open' ? t.root.status !== 'resolved' : t.root.status === 'resolved'));
  const items: RailItem[] = shown.map((t) => ({ id: t.root.id, anno: threadToAnnotation(t, 'You'), resolved: t.root.status === 'resolved', orphaned: orphans.has(t.root.id), canEdit: false, canRemove: false }));

  const pane = paneRef.current?.getBoundingClientRect();
  let toolbarPos: { x: number; y: number } | null = null;
  let popPos: { x: number; y: number } | null = null;
  if (sel && pane) {
    const r = sel.rect, cx = pane.left + r.left + r.width / 2, above = pane.top + r.top - 46;
    toolbarPos = { x: Math.max(pane.left + 6, Math.min(cx - 86, pane.right - 180)), y: above < pane.top + 6 ? pane.top + r.top + r.height + 12 : above };
    popPos = { x: Math.max(pane.left + 8, Math.min(cx - 160, pane.right - 332)), y: Math.min(pane.top + r.top + r.height + 12, pane.bottom - 250) };
  }
  const toggleFull = () => void app.requestDisplayMode({ mode: mode === 'fullscreen' ? 'inline' : 'fullscreen' });

  return (
    <div className="op-app">
      <TopBar
        brand="opendocs" brandHref="https://opendocs.smithgajjar.dev" title={view.title}
        chip={<>
          <span className="op-chip">v{view.version}</span>
          {newer && <button className="od-newver" onClick={() => { setView(newer); setNewer(null); setOrphans(new Set()); }}><span className="op-live-dot" /> New version</button>}
        </>}
        actions={[
          ...(canFull ? [{ id: 'full', icon: mode === 'fullscreen' ? 'fullscreen_exit' : 'fullscreen', title: mode === 'fullscreen' ? 'Back to chat' : 'Expand', onClick: toggleFull, active: mode === 'fullscreen' }] : []),
          { id: 'comments', icon: 'panel_right', title: `Comments (${openCount} open)`, onClick: () => setRailOpen((v) => !v), active: railOpen, badge: openCount },
        ]}
      />
      <div className="op-app-body">
        <div className="od-doc-pane" ref={paneRef}>
          <iframe key={view.versionId} ref={frameRef} className="od-frame" sandbox="allow-scripts allow-modals" srcDoc={view.html} title="document" />
        </div>
        <SlidePanel open={railOpen} side="right" width={mode === 'inline' ? 300 : 340}>
          <div className="od-rail">
            <RailHeader count={openCount} filter={filter} counts={counts} onFilter={setFilter} onClose={() => setRailOpen(false)} />
            {items.length === 0 && (
              <div className="od-rail-empty"><Icon name="chat_bubble" size={22} /><div>Select text in the document to comment, ask or suggest.</div></div>
            )}
            <AnchoredRail
              items={items} anchors={layout.anchors} scrollTop={layout.scrollTop} scrollHeight={layout.scrollHeight} offset={48}
              focusId={focusId} canComment
              onFocus={(id) => { setFocusId(id); post({ type: 'opendocs:scroll-to', id }); }}
              onEdit={() => {}} onRemove={() => {}} onReact={() => {}}
              onResolve={(id) => void resolve(id)} onReply={(id, b) => void reply(id, b)}
              onWheel={(dy) => post({ type: 'opendocs:scroll-by', dy })}
            />
          </div>
        </SlidePanel>
      </div>
      <div className="od-sendbar">
        <span>{status || (unsent.length ? `${unsent.length} comment${unsent.length === 1 ? '' : 's'} not sent yet` : 'Comment on any words, then send them to Claude.')}</span>
        <button className="op-btn op-btn-primary op-btn-md" disabled={!unsent.length} onClick={() => void send()}>Send to Claude</button>
      </div>

      {sel && toolbarPos && !composer && <SelectionToolbar pos={toolbarPos} onAction={onToolbar} />}
      {sel && popPos && composer === 'suggestion' && <SuggestionPopover pos={popPos} quote={sel.anchor.quote} onCancel={() => { setComposer(null); setSel(null); }} onSave={(body, suggestion) => void add({ type: 'suggestion', body, suggestion })} />}
      {sel && popPos && (composer === 'comment' || composer === 'question') && <CommentPopover pos={popPos} type={composer} quote={sel.anchor.quote} onCancel={() => { setComposer(null); setSel(null); }} onSave={(body) => void add({ type: composer, body })} />}
    </div>
  );
}
