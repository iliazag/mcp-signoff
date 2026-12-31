#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createDemoStore, startingOrders, startingProducts } from './store.js';

const products = startingProducts();
const orders = startingOrders();
serveStdio(() => createDemoStore(products, orders));
