import React from 'react';
import { Icon } from '../icons';

export const CONNECT_EVENT = 'opendocs:connect';

export default function Announce() {
  const go = (e: React.MouseEvent) => {
    e.preventDefault();
    // The hero owns the pill state: ask it to switch to MCP Server and focus it.
    window.dispatchEvent(new Event(CONNECT_EVENT));
  };
  return (
    <a className="an" href="#connect" onClick={go}>
      <span className="an-tag">New</span>
      <span>Add the opendocs MCP server to Claude as a custom connector. Docs open right inside the chat.</span>
      <span className="an-go">Get your URL <Icon name="arrow_right" size={12} /></span>
    </a>
  );
}
