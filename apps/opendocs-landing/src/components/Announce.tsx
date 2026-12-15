import React from 'react';
import { Icon } from '../icons';

export default function Announce() {
  return (
    <a className="an" href="#connect">
      <span className="an-tag">New</span>
      <span>Add opendocs to Claude as a custom connector. Docs open inside the chat.</span>
      <span className="an-go">Get your URL <Icon name="arrow_right" size={12} /></span>
    </a>
  );
}
