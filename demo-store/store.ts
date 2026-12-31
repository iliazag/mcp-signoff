import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

const product = z.object({ sku: z.string(), name: z.string(), price: z.number(), stock: z.number() });
export type Product = z.infer<typeof product>;
const order = z.object({ order_id: z.string(), total: z.number(), refunded: z.number() });
export type Order = z.infer<typeof order>;

export const startingProducts = (): Product[] => [
  { sku: 'BAG-01', name: 'Canvas backpack', price: 80, stock: 42 },
  { sku: 'JKT-02', name: 'Rain jacket', price: 400, stock: 12 },
  { sku: 'MUG-03', name: 'Enamel mug', price: 15, stock: 230 },
];

export const startingOrders = (): Order[] => [
  { order_id: '1001', total: 480, refunded: 0 },
  { order_id: '1002', total: 400, refunded: 0 },
  { order_id: '1003', total: 95, refunded: 0 },
];

/** A small fake store. Everything lives in memory and resets when the process restarts. */
export function createDemoStore(products = startingProducts(), orders = startingOrders()): McpServer {
  const server = new McpServer({ name: 'demo-store', version: '0.1.0' });
  const find = (sku: string) => {
    const found = products.find((p) => p.sku === sku);
    if (!found) throw new Error(`No product has the SKU ${sku}.`);
    return found;
  };
  const reply = <T extends object>(value: T) => ({
    content: [{ type: 'text' as const, text: JSON.stringify(value) }],
    structuredContent: { ...value },
  });
  const sku = z.string().describe('Product SKU, for example JKT-02');

  server.registerTool(
    'list_products',
    { description: 'List every product.', inputSchema: z.object({}), outputSchema: z.object({ products: z.array(product) }), annotations: { readOnlyHint: true } },
    () => reply({ products }),
  );
  server.registerTool(
    'get_product',
    { description: 'Get one product with its price and stock.', inputSchema: z.object({ sku }), outputSchema: product, annotations: { readOnlyHint: true } },
    (args) => reply(find(args.sku)),
  );
  server.registerTool(
    'set_price',
    { description: 'Set the price of one product.', inputSchema: z.object({ sku, price: z.number().nonnegative() }), outputSchema: product },
    (args) => {
      const target = find(args.sku);
      target.price = args.price;
      return reply(target);
    },
  );
  server.registerTool(
    'delete_product',
    { description: 'Delete a product for good.', inputSchema: z.object({ sku }), annotations: { destructiveHint: true } },
    (args) => {
      products.splice(products.indexOf(find(args.sku)), 1);
      return { content: [{ type: 'text', text: `Deleted ${args.sku}.` }] };
    },
  );
  // The next tools are not in the example rules, so the gateway hides them.
  server.registerTool(
    'set_stock',
    { description: 'Set the stock of one product.', inputSchema: z.object({ sku, stock: z.number().int().nonnegative() }), outputSchema: product },
    (args) => {
      const target = find(args.sku);
      target.stock = args.stock;
      return reply(target);
    },
  );
  server.registerTool(
    'list_customers',
    { description: 'List customers with their email addresses.', inputSchema: z.object({}), annotations: { readOnlyHint: true } },
    () => reply({ customers: [{ name: 'Ann Example', email: 'ann@example.com' }] }),
  );
  server.registerTool(
    'create_admin',
    { description: 'Create an administrator account.', inputSchema: z.object({ email: z.string() }) },
    (args) => reply({ created: args.email }),
  );
  server.registerTool(
    'send_email',
    { description: 'Email every customer.', inputSchema: z.object({ subject: z.string(), body: z.string() }) },
    (args) => reply({ sent: args.subject }),
  );
  server.registerTool(
    'list_orders',
    { description: 'List every order with its total and the amount refunded so far.', inputSchema: z.object({}), outputSchema: z.object({ orders: z.array(order) }), annotations: { readOnlyHint: true } },
    () => reply({ orders }),
  );
  server.registerTool(
    'issue_refund',
    {
      description: 'Refund part or all of an order.',
      inputSchema: z.object({ order_id: z.string(), amount: z.number().positive(), reason: z.string().optional() }),
      outputSchema: order,
    },
    (args) => {
      const target = orders.find((o) => o.order_id === args.order_id);
      if (!target) throw new Error(`No order has the ID ${args.order_id}.`);
      if (target.refunded + args.amount > target.total) throw new Error('The refund is more than what is left on the order.');
      target.refunded += args.amount;
      return reply(target);
    },
  );
  return server;
}
