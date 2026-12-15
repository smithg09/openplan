import React, { useState } from 'react';
import { Icon, GithubIcon, CopyIcon, CheckSmIcon } from '../icons';
import { CONNECT_EVENT } from './Announce';
import { connectorKey, connectorUrl } from '../lib-connect';

const MCP = {
  id: 'mcp', label: 'MCP Server', iconSrc: '/assets/icon-mcp.svg', label2: 'Then, in Claude, ChatGPT or VS Code:',
  steps: [
    'Settings → Connectors → Add custom connector, paste the URL (no sign-in)',
    'Ask: “Write the Q3 launch plan as an opendocs doc”. It opens in the chat as the opendocs MCP App: comment on exact words, send them, and the next version appears.',
    'This URL is your workspace and only password. Keep it private.',
  ],
};
const AGENTS = [
  MCP,
  { id: 'claude', label: 'Claude Code', iconSrc: '/assets/icon-claude.svg', label2: 'Then run:', steps: ['opendocs install claude', 'Ask: “Write the Q3 launch plan as an opendocs doc”'] },
  { id: 'codex', label: 'Codex', iconSrc: '/assets/icon-codex.png', label2: 'Then run:', steps: ['opendocs install codex', 'Restart Codex, then ask it to publish a doc for review'] },
  { id: 'agy', label: 'Antigravity CLI', iconSrc: '/assets/icon-antigravity-color.png', label2: 'Then run:', steps: ['opendocs install agy', 'Restart agy, then ask it to publish a doc for review'] },
];

function CopyBtn({ text }: { text: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button className="icopy" onClick={() => { navigator.clipboard.writeText(text).catch(() => {}); setOk(true); setTimeout(() => setOk(false), 2000); }}>
      {ok ? <><CheckSmIcon /> Copied</> : <><CopyIcon /> Copy</>}
    </button>
  );
}

export default function Hero() {
  const mcpKey = React.useMemo(() => connectorKey(), []);
  const [active, setActive] = useState('mcp');
  const mcpChip = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    const on = () => {
      setActive('mcp');
      document.getElementById('connect')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      mcpChip.current?.focus({ preventScroll: true });
    };
    window.addEventListener(CONNECT_EVENT, on);
    return () => window.removeEventListener(CONNECT_EVENT, on);
  }, []);
  const a = AGENTS.find((x) => x.id === active)!;
  const cmd = 'curl -fsSL https://openplan.smithgajjar.dev/install.sh | bash -s opendocs';
  return (
    <div className="hero">
      <div className="hbadge"><span className="bdot" />For teams that work with agents</div>
      <h1 className="hh1">Agents draft the docs.<br />Your team<br /><em>shapes them.</em></h1>
      <p className="hsub">
        Agents can write great interactive docs: plans, specs, reports, code docs, PR write-ups.
        opendocs gives them a home where your whole team reads, comments and decides together,
        while the agent picks up every comment and keeps the doc improving. Every version is kept.
      </p>

      <div className="hrow">
        {AGENTS.map((x) => (
          <button key={x.id} ref={x.id === 'mcp' ? mcpChip : undefined} className={`hchip${active === x.id ? ' hca' : ''}`} onClick={() => setActive(x.id)}>
            <span className="hchip-icon">{x.iconSrc ? <img src={x.iconSrc} alt="" className="hchip-img" /> : <Icon name="link" size={16} />}</span>{x.label}
          </button>
        ))}
      </div>

      <div className="iwrap" id="connect">
        {active === 'mcp' ? (
          <div className="ibox">
            <span className="ips"><Icon name="link" size={14} /></span>
            <span className="icmd cn-url">{connectorUrl(mcpKey)}</span>
            <CopyBtn text={connectorUrl(mcpKey)} />
          </div>
        ) : (
          <div className="ibox">
            <span className="ips">$</span>
            <span className="icmd">curl -fsSL https://openplan.smithgajjar.dev/install.sh | bash -s <span className="hl">opendocs</span></span>
            <CopyBtn text={cmd} />
          </div>
        )}
        <div className="islabel">{a.label2}</div>
        {a.steps.map((s) => <div className="istep" key={s}>{s}</div>)}
      </div>

      <div className="hctas">
        <a href="/app/" className="btnp">Open the app <Icon name="arrow_right" size={14} /></a>
        <a href="#demo" className="btno">See the review UI <Icon name="arrow_down" size={14} /></a>
        <a href="https://github.com/smithg09/openplan" target="_blank" rel="noreferrer" className="btno"><GithubIcon /> View on GitHub</a>
      </div>
    </div>
  );
}
