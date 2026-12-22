// Tool registry: shared by the MCP HTTP servers (Node) and the in-page stub (browser build).
// Every result follows the Swiggy MCP convention: structuredContent = { success, data, message? }
// on success, { success: false, error: { message } } with isError on failure.
import { validate } from './schema.js';
import { ToolError } from './errors.js';

export const success = ({ data, text, message }) => ({
  content: [{ type: 'text', text: text ?? message ?? 'OK' }],
  structuredContent: { success: true, data, ...(message ? { message } : {}) },
});

export const failure = (message) => ({
  isError: true,
  content: [{ type: 'text', text: message }],
  structuredContent: { success: false, error: { message } },
});

export const toolList = (tools) =>
  tools.map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, annotations }));

export async function runTool(tools, name, args, ctx) {
  const tool = tools.find((t) => t.name === name);
  if (!tool) return failure(`Unknown tool: ${name}`);
  const input = args ?? {};
  const bad = validate(tool.inputSchema, input);
  if (bad) return failure(bad);
  try {
    return success(await tool.run(input, ctx));
  } catch (err) {
    if (err instanceof ToolError) return failure(err.message);
    return failure(`Internal error: ${err?.message ?? err}`);
  }
}
