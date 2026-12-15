import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
// The same styles opendocs-ui ships: tokens, chrome primitives, rail, popovers.
import '../../opendocs-ui/src/index.css';
import './mcp.css';

ReactDOM.createRoot(document.getElementById('root')!).render(<App />);
