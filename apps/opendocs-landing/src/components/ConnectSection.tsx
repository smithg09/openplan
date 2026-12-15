import React, { useState } from 'react';
import Reveal from './Reveal';
import { Icon, CopyIcon, CheckSmIcon } from '../icons';
import { connectorKey, connectorUrl } from '../lib-connect';

const CLIENTS = [
  { id: 'claude', label: 'Claude', steps: ['Open Settings, then Connectors.', 'Choose Add custom connector and paste the URL. Leave sign-in empty.', 'Start a chat and ask: “Write the Q3 launch plan as an opendocs doc.”'] },
  { id: 'chatgpt', label: 'ChatGPT', steps: ['Turn on developer mode in Settings, then Connectors.', 'Create a connector, paste the URL and choose no authentication.', 'Ask ChatGPT to write a doc and open it for review.'] },
  { id: 'vscode', label: 'VS Code', steps: ['Run “MCP: Add Server”, choose HTTP and paste the URL.', 'Or add it to .vscode/mcp.json under servers as { "type": "http", "url": "…" }.', 'Ask Copilot to publish a doc in agent mode.'] },
];

export default function ConnectSection() {
  const [client, setClient] = useState('claude');
  const [key, setKey] = useState(() => connectorKey());
  const [ok, setOk] = useState(false);
  const url = connectorUrl(key);
  const c = CLIENTS.find((x) => x.id === client)!;
  return (
    <section className="ps cn-sec" id="connect">
      <div className="wrap">
        <Reveal>
          <div className="slabel">Add it to your AI app</div>
          <h2 className="stitle">One URL. Docs open inside the chat.</h2>
          <p className="ssub">Add opendocs as a custom connector. The model writes the doc, it opens right next to the conversation, you comment on the exact words, and the model reads them and ships the next version. No account, no install.</p>
        </Reveal>
        <Reveal i={1}>
          <div className="cn-box">
            <div className="hrow">
              {CLIENTS.map((x) => (
                <button key={x.id} className={`hchip${client === x.id ? ' hca' : ''}`} onClick={() => setClient(x.id)}>{x.label}</button>
              ))}
            </div>
            <div className="ibox">
              <span className="ips"><Icon name="link" size={14} /></span>
              <span className="icmd cn-url">{url}</span>
              <button className="icopy" onClick={() => { navigator.clipboard.writeText(url).catch(() => {}); setOk(true); setTimeout(() => setOk(false), 2000); }}>
                {ok ? <><CheckSmIcon /> Copied</> : <><CopyIcon /> Copy</>}
              </button>
            </div>
            <ol className="sh-steps">
              {c.steps.map((s, i) => <li key={s}><span className="sh-n">0{i + 1}</span><div><p>{s}</p></div></li>)}
            </ol>
            <p className="cn-note">
              This URL is your workspace and its only password: anyone who has it can read and edit your documents, so don’t share it. It was made in your browser and is kept on this device.{' '}
              <button className="cn-link" onClick={() => setKey(connectorKey(true))}>Make a new one</button> (your old documents stay under the old URL).
            </p>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
