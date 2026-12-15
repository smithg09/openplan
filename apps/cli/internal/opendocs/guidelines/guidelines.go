// Package guidelines embeds the HTML authoring contract agents follow when they
// write opendocs documents. It lives here (not in cmd/opendocs) so both the CLI
// (`opendocs guidelines`) and the MCP server can serve the same text.
package guidelines

import _ "embed"

//go:embed guidelines.md
var Markdown string
