// What the prototype's scripts expect to find on window: React, ReactDOM
// (createRoot) and htm. Imported first by boot.js.
import React from 'react';
import * as ReactDOMClient from 'react-dom/client';
import htm from 'htm';

window.React = React;
window.ReactDOM = { createRoot: ReactDOMClient.createRoot };
window.htm = htm;
