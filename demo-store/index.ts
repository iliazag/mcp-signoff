#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createDemoStore, startingProducts } from './store.js';

const products = startingProducts();
serveStdio(() => createDemoStore(products));
