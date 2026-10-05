'use strict';
const express = require('express');
const cors = require('cors');
const compression = require('compression');
const env = require('./config/env');
const { notFound, errorHandler } = require('./middleware/error');

const app = express();
app.use(compression());                // lists are repetitive JSON; gzip cuts them to a fraction
app.use(cors());                       // wide open on purpose while building
app.use(express.json({ limit: '16mb' }));   // a work order of long client lines is large

app.get('/health', (_req, res) => res.json({ ok: true, at: new Date().toISOString() }));
app.use('/api', require('./routes'));

app.use(notFound);
app.use(errorHandler);

module.exports = app;
