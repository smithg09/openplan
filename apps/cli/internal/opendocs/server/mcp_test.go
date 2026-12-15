package server

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/smithg09/openplan/cli/internal/opendocs/auth"
	"github.com/smithg09/openplan/cli/internal/opendocs/store"
)

const (
	keyA = "workspaceAAAAAAAAAAAAAAAAAAAAAAAAA"
	keyB = "workspaceBBBBBBBBBBBBBBBBBBBBBBBBB"
)

type mcpEnv struct {
	t  *testing.T
	ts *httptest.Server
	px *Server
}

func newMCPEnv(t *testing.T, limits Limits) *mcpEnv {
	t.Helper()
	key, _ := auth.NewRandomKey()
	signer, _ := auth.NewSigner(key)
	grants := auth.NewFileGrants(filepath.Join(t.TempDir(), "grants.json"))
	owners := auth.NewFileOwners(filepath.Join(t.TempDir(), "owners.json"))
	st := store.NewWithBase(t.TempDir()).Backend()
	px := NewProxy(st, grants, signer, "test").WithLimits(limits)
	ts := httptest.NewServer(nil)
	px.WithMCP(owners, ts.URL, "https://web.example/app")
	ts.Config.Handler = px.Handler()
	t.Cleanup(ts.Close)
	return &mcpEnv{t: t, ts: ts, px: px}
}

func (e *mcpEnv) connect(key string) *mcp.ClientSession {
	e.t.Helper()
	c := mcp.NewClient(&mcp.Implementation{Name: "test", Version: "0"}, nil)
	sess, err := c.Connect(context.Background(), &mcp.StreamableClientTransport{Endpoint: e.ts.URL + "/mcp/" + key}, nil)
	if err != nil {
		e.t.Fatalf("connect: %v", err)
	}
	e.t.Cleanup(func() { sess.Close() })
	return sess
}

func call(t *testing.T, s *mcp.ClientSession, name string, args map[string]any) *mcp.CallToolResult {
	t.Helper()
	res, err := s.CallTool(context.Background(), &mcp.CallToolParams{Name: name, Arguments: args})
	if err != nil {
		t.Fatalf("%s: %v", name, err)
	}
	return res
}

func structured[T any](t *testing.T, res *mcp.CallToolResult) T {
	t.Helper()
	b, _ := json.Marshal(res.StructuredContent)
	var v T
	if err := json.Unmarshal(b, &v); err != nil {
		t.Fatalf("decode %s: %v", b, err)
	}
	return v
}

func resText(res *mcp.CallToolResult) string {
	var b strings.Builder
	for _, c := range res.Content {
		if tc, ok := c.(*mcp.TextContent); ok {
			b.WriteString(tc.Text)
		}
	}
	return b.String()
}

const sampleDoc = `<!doctype html><html><head><title>Retro</title></head><body><p>The queue is slow.</p><p>Fix it. Fix it.</p></body></html>`

func TestMCPToolsAndViewMetadata(t *testing.T) {
	e := newMCPEnv(t, DefaultLimits())
	s := e.connect(keyA)
	tools, err := s.ListTools(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	by := map[string]*mcp.Tool{}
	for _, tl := range tools.Tools {
		by[tl.Name] = tl
	}
	for _, name := range []string{"get_guidelines", "create_doc", "open_doc", "update_doc", "edit_doc", "list_docs", "get_comments", "reply_comment", "resolve_comments", "list_versions", "restore_version", "share_doc", "get_doc", "add_comment", "set_comment_status"} {
		if by[name] == nil {
			t.Errorf("missing tool %s", name)
		}
	}
	ui, _ := by["create_doc"].Meta["ui"].(map[string]any)
	if ui["resourceUri"] != mcpViewURI {
		t.Errorf("create_doc should point at the view, meta=%v", by["create_doc"].Meta)
	}
	appOnly, _ := by["get_doc"].Meta["ui"].(map[string]any)
	if vis, _ := json.Marshal(appOnly["visibility"]); string(vis) != `["app"]` {
		t.Errorf("get_doc should be app-only, got %s", vis)
	}
	if ui, _ := by["edit_doc"].Meta["ui"].(map[string]any); ui["visibility"] != nil {
		t.Errorf("model tools must stay model-visible: %v", ui)
	}
	rr, err := s.ReadResource(context.Background(), &mcp.ReadResourceParams{URI: mcpViewURI})
	if err != nil || len(rr.Contents) != 1 || rr.Contents[0].MIMEType != mcpAppMIME {
		t.Fatalf("view resource: %v %+v", err, rr)
	}
}

func TestMCPRoundTrip(t *testing.T) {
	e := newMCPEnv(t, DefaultLimits())
	s := e.connect(keyA)

	if g := resText(call(t, s, "get_guidelines", nil)); !strings.Contains(g, "self-contained") {
		t.Errorf("guidelines look wrong: %.80s", g)
	}

	v := structured[docView](t, call(t, s, "create_doc", map[string]any{"html": sampleDoc}))
	if v.Title != "Retro" || v.Version != 1 || !strings.Contains(v.HTML, "The queue is slow.") || !strings.Contains(v.HTML, "opendocs") {
		t.Fatalf("create_doc view: %+v", v)
	}

	// The reviewer (the view) comments on the exact words.
	c := structured[commentOut](t, call(t, s, "add_comment", map[string]any{
		"doc": v.Doc, "body": "which queue?", "type": "question",
		"anchor": map[string]any{"quote": "The queue is slow."},
	}))
	got := structured[commentsOut](t, call(t, s, "get_comments", map[string]any{"doc": v.Doc}))
	if len(got.Comments) != 1 || got.Comments[0].Quote != "The queue is slow." || got.Comments[0].ID != c.ID {
		t.Fatalf("comments: %+v", got)
	}
	if got.Notice == "" {
		t.Error("comments must carry the untrusted-text notice")
	}

	// Ambiguous and missing finds are refused, not guessed.
	for _, find := range []string{"Fix it.", "nope"} {
		res, err := s.CallTool(context.Background(), &mcp.CallToolParams{Name: "edit_doc", Arguments: map[string]any{
			"doc": v.Doc, "edits": []map[string]any{{"find": find, "replace": "x"}}}})
		if err != nil || !res.IsError {
			t.Errorf("edit with find %q should be a tool error, got %v %v", find, res, err)
		}
	}

	// A real edit makes v2 and resolves the thread.
	v2 := structured[docView](t, call(t, s, "edit_doc", map[string]any{
		"doc": v.Doc, "resolves": []string{c.ID},
		"edits": []map[string]any{{"find": "The queue is slow.", "replace": "The billing queue is slow."}},
	}))
	if v2.Version != 2 || !strings.Contains(v2.HTML, "The billing queue is slow.") || v2.VersionID == v.VersionID {
		t.Fatalf("edit_doc view: %+v", v2)
	}
	if open := structured[commentsOut](t, call(t, s, "get_comments", map[string]any{"doc": v.Doc})); len(open.Comments) != 0 {
		t.Errorf("resolved comment should be hidden by default: %+v", open)
	}
	if all := structured[commentsOut](t, call(t, s, "get_comments", map[string]any{"doc": v.Doc, "all": true})); len(all.Comments) != 1 || all.Comments[0].Status != "resolved" {
		t.Errorf("all=true should include resolved: %+v", all)
	}

	// Replies, versions, restore, list.
	call(t, s, "reply_comment", map[string]any{"doc": v.Doc, "comment": c.ID, "body": "billing"})
	vs := structured[versionsOut](t, call(t, s, "list_versions", map[string]any{"doc": v.Doc}))
	if len(vs.Versions) != 2 || !vs.Versions[1].Head {
		t.Fatalf("versions: %+v", vs)
	}
	if r := structured[docView](t, call(t, s, "restore_version", map[string]any{"doc": v.Doc, "version": vs.Versions[0].ID})); r.Version != 3 || !strings.Contains(r.HTML, "The queue is slow.") {
		t.Errorf("restore: %+v", r)
	}
	if l := structured[listOut](t, call(t, s, "list_docs", nil)); len(l.Docs) != 1 || l.Docs[0].Title != "Retro" || l.Docs[0].Version != 3 {
		t.Errorf("list_docs: %+v", l)
	}
}

func TestMCPWorkspacesAreIsolated(t *testing.T) {
	e := newMCPEnv(t, DefaultLimits())
	a, b := e.connect(keyA), e.connect(keyB)
	v := structured[docView](t, call(t, a, "create_doc", map[string]any{"html": sampleDoc}))

	for _, name := range []string{"open_doc", "get_doc", "get_comments", "list_versions"} {
		res, err := b.CallTool(context.Background(), &mcp.CallToolParams{Name: name, Arguments: map[string]any{"doc": v.Doc}})
		if err != nil || !res.IsError {
			t.Errorf("%s from another workspace must fail, got %v %v", name, res, err)
		}
	}
	if l := structured[listOut](t, call(t, b, "list_docs", nil)); len(l.Docs) != 0 {
		t.Errorf("workspace B sees A's docs: %+v", l)
	}
	if l := structured[listOut](t, call(t, a, "list_docs", nil)); len(l.Docs) != 1 {
		t.Errorf("workspace A lost its doc: %+v", l)
	}
}

func TestMCPShareLinkOpensTheSameDocument(t *testing.T) {
	e := newMCPEnv(t, DefaultLimits())
	s := e.connect(keyA)
	v := structured[docView](t, call(t, s, "create_doc", map[string]any{"html": sampleDoc}))
	sh := structured[shareOut](t, call(t, s, "share_doc", map[string]any{"doc": v.Doc, "role": "commenter"}))

	u, err := url.Parse(sh.URL)
	if err != nil || !strings.HasPrefix(sh.URL, "https://web.example/app/d/"+v.Doc+"?proxy=") {
		t.Fatalf("share url: %q %v", sh.URL, err)
	}
	token := strings.TrimPrefix(u.Fragment, "t=")
	if proxy := u.Query().Get("proxy"); proxy != e.ts.URL {
		t.Errorf("proxy param = %q, want %q", proxy, e.ts.URL)
	}
	req, _ := http.NewRequest("GET", e.ts.URL+"/api/docs/"+v.Doc+"/versions", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err := http.DefaultClient.Do(req)
	if err != nil || resp.StatusCode != 200 {
		t.Fatalf("shared token should read the doc: %v %v", resp, err)
	}
	resp.Body.Close()

	if res, _ := s.CallTool(context.Background(), &mcp.CallToolParams{Name: "share_doc", Arguments: map[string]any{"doc": v.Doc, "role": "root"}}); !res.IsError {
		t.Error("unknown role must be refused")
	}
}

func TestMCPRejectsBadKeysAndLimits(t *testing.T) {
	l := DefaultLimits()
	l.CreatePerHour, l.MaxVersions = 2, 2
	e := newMCPEnv(t, l)

	for _, key := range []string{"short", "has.dots.in.it.xxxxxxxxxxxxxxxx", strings.Repeat("a", 200)} {
		resp, err := http.Post(e.ts.URL+"/mcp/"+key, "application/json", strings.NewReader(`{}`))
		if err != nil || resp.StatusCode != 404 {
			t.Errorf("key %q: want 404, got %v %v", key, resp, err)
		}
		resp.Body.Close()
	}
	if resp, _ := http.Get(e.ts.URL + "/mcp"); resp.StatusCode == 200 {
		t.Error("bare /mcp must not be served")
	}

	s := e.connect(keyA)
	v := structured[docView](t, call(t, s, "create_doc", map[string]any{"html": sampleDoc}))
	call(t, s, "update_doc", map[string]any{"doc": v.Doc, "html": sampleDoc + "<!--2-->"})
	if res, _ := s.CallTool(context.Background(), &mcp.CallToolParams{Name: "update_doc", Arguments: map[string]any{"doc": v.Doc, "html": sampleDoc + "<!--3-->"}}); !res.IsError {
		t.Error("version quota must apply to MCP writes")
	}
	call(t, s, "create_doc", map[string]any{"html": sampleDoc})
	if res, _ := s.CallTool(context.Background(), &mcp.CallToolParams{Name: "create_doc", Arguments: map[string]any{"html": sampleDoc}}); !res.IsError || !strings.Contains(resText(res), "rate limit") {
		t.Errorf("create rate limit must apply to MCP, got %v", res)
	}
}

func TestMCPWritesReachLiveViewers(t *testing.T) {
	e := newMCPEnv(t, DefaultLimits())
	s := e.connect(keyA)
	v := structured[docView](t, call(t, s, "create_doc", map[string]any{"html": sampleDoc}))
	sub, ok := e.px.hub.join(v.Doc)
	if !ok {
		t.Fatal("join")
	}
	defer e.px.hub.leave(v.Doc, sub)
	sub.take() // the presence hello
	call(t, s, "add_comment", map[string]any{"doc": v.Doc, "body": "hi", "anchor": map[string]any{"quote": "The queue"}})
	select {
	case <-sub.wake:
	case <-time.After(2 * time.Second):
		t.Fatal("no live event after an MCP write")
	}
	if got := sub.take(); len(got) != 1 || got[0] != "comments" {
		t.Errorf("events = %v, want [comments]", got)
	}
}

// Hosted proxies receive the public Host header over a loopback connection; the
// SDK's rebinding protection answered that with 403, which Claude reports as
// "the server asked for sign-in".
func TestMCPAcceptsPublicHostBehindAProxy(t *testing.T) {
	e := newMCPEnv(t, DefaultLimits())
	req, _ := http.NewRequest("POST", e.ts.URL+"/mcp/"+keyA, strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"0"}}}`))
	req.Host = "opendocs-proxy.onrender.com"
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		t.Fatalf("status = %d, want 200", resp.StatusCode)
	}
}

// Without a configured public URL, links use the origin the connector was called
// on, and the hosted proxy's links open in the hosted web app.
func TestMCPShareLinkNeverUsesTheListenAddress(t *testing.T) {
	s := &Server{}
	ctx := context.WithValue(context.Background(), baseKey{}, "https://opendocs-proxy.onrender.com")
	want := "https://opendocs.smithgajjar.dev/app/d/abc?proxy=https%3A%2F%2Fopendocs-proxy.onrender.com#t=tk"
	if got := s.shareLink(ctx, "abc", "tk"); got != want {
		t.Errorf("hosted link = %q", got)
	}
	ctx = context.WithValue(context.Background(), baseKey{}, "https://docs.team.example")
	if got := s.shareLink(ctx, "abc", "tk"); got != "https://docs.team.example/d/abc#t=tk" {
		t.Errorf("self-hosted link = %q", got)
	}
	r := httptest.NewRequest("POST", "/", nil)
	r.Host = "docs.team.example"
	if got := requestBase(r); got != "https://docs.team.example" {
		t.Errorf("requestBase = %q", got)
	}
}

func TestMCPViewSharing(t *testing.T) {
	e := newMCPEnv(t, DefaultLimits())
	a, b := e.connect(keyA), e.connect(keyB)
	v := structured[docView](t, call(t, a, "create_doc", map[string]any{"html": sampleDoc}))
	if v.Server != e.ts.URL {
		t.Errorf("view server = %q", v.Server)
	}
	made := structured[mintOut](t, call(t, a, "mint_share", map[string]any{"doc": v.Doc, "role": "viewer", "label": "x"}))
	if made.Token == "" {
		t.Fatal("no token")
	}
	list := structured[sharesOut](t, call(t, a, "list_shares", map[string]any{"doc": v.Doc}))
	if len(list.Shares) != 1 || list.Shares[0].ID != made.ID {
		t.Fatalf("shares: %+v", list)
	}
	for _, name := range []string{"list_shares", "get_raw"} {
		if res, _ := b.CallTool(context.Background(), &mcp.CallToolParams{Name: name, Arguments: map[string]any{"doc": v.Doc}}); !res.IsError {
			t.Errorf("%s must be refused for another workspace", name)
		}
	}
	call(t, a, "revoke_share", map[string]any{"doc": v.Doc, "id": made.ID})
	if l := structured[sharesOut](t, call(t, a, "list_shares", map[string]any{"doc": v.Doc})); len(l.Shares) != 0 {
		t.Errorf("revoke left %+v", l)
	}
	if r := structured[rawOut](t, call(t, a, "get_raw", map[string]any{"doc": v.Doc})); r.HTML != sampleDoc {
		t.Error("raw should be the original HTML")
	}
}
