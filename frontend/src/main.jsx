import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import './proto.css';
import './fit.css';
import './unslop.css';
import './look-v2.css';
import './storeV2.css';
import App from './App';

createRoot(document.getElementById('root')).render(
  <React.StrictMode><App /></React.StrictMode>
);
