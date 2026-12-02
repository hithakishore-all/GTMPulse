#!/usr/bin/env node
// GTM Pulse MCP server (stdio). Read-only: Claude can search buyer signals, look up an account,
// list what is waiting on sellers and read the metrics. It cannot approve, edit or send anything.
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');
const { makeSource } = require('./data');
const T = require('./tools');

const INSTRUCTIONS = `GTM Pulse holds buyer replies to AI-recommended outreach, classified into signals, plus seller adoption and impact metrics.
When you answer from these tools: quote the buyer's words exactly (buyer_quote or buyer_words) in quotation marks, cite the evidence_id, and name the account and contact.
Say when a signal needs human review or has low confidence. Silence or opens are "insufficient evidence", never a "no".
Keep the attribution labels straight: AI-influenced is not AI-attributable. Feedback Loop changes are proposals until an owner approves them; never describe a proposal as applied. The data in the bundled demo is synthetic and fictional; say so if asked about real companies.`;

async function main() {
  const source = makeSource();
  const server = new McpServer({ name: 'gtm-pulse', version: '1.0.0' }, { instructions: INSTRUCTIONS });
  const reply = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(Object.assign({ data_source: source.mode }, obj), null, 1) }] });
  const guard = (fn) => async (args) => {
    try { const { run, decisions } = await source.load(); return reply(fn(run, decisions, args || {})); }
    catch (e) { return { isError: true, content: [{ type: 'text', text: `GTM Pulse could not answer: ${e.message}` }] }; }
  };
  const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

  server.registerTool('search_signals', {
    title: 'Search buyer signals',
    description: 'Find buyer replies and meeting notes by what the buyer said, signal class, extracted field or account. Use for questions like "which accounts said budget opens next quarter?" or "who asked to bring in a stakeholder?". Returns each match with the buyer\'s exact words, the quoted evidence for every extracted field, confidence and an evidence ID.',
    inputSchema: {
      query: z.string().max(200).optional().describe('Words the buyer used or their meaning, e.g. "budget opens next quarter", "Salesforce integration", "already use another tool"'),
      signal_class: z.enum(T.CLASSES).optional().describe('high_intent, future_buying, conditional, negative, product_feedback or insufficient'),
      field: z.enum(['meeting', 'stakeholder', 'timing', 'budget', 'requirement', 'objection', 'feature_gap']).optional().describe('Only signals where this field was extracted'),
      account: z.string().max(100).optional().describe('Part of an account name'),
      include_holdout: z.boolean().optional().describe('Include replies from the holdout cohort (seller-sourced outreach). Default true'),
      limit: z.number().int().min(1).max(50).optional().describe('Max signals to return, default 20'),
    },
    annotations: RO,
  }, guard((run, d, a) => T.searchSignals(run, d, a)));

  server.registerTool('get_account', {
    title: 'Account signal history',
    description: 'Everything GTM Pulse knows about one account: every buyer signal with quotes, the recommended next actions and whether the owner approved them, stalled outreach and bounced contacts.',
    inputSchema: { account: z.string().min(2).max(100).describe('Account name or part of it, e.g. "Northwind"') },
    annotations: RO,
  }, guard((run, d, a) => T.getAccount(run, d, a)));

  server.registerTool('list_pending_actions', {
    title: 'What is waiting on sellers',
    description: 'Signals and items waiting on an account owner\'s decision, plus approved outreach that was never sent and stale contacts. Optionally for one owner (seller name).',
    inputSchema: { owner: z.string().max(60).optional().describe('Seller name, e.g. "Maya Chen"') },
    annotations: RO,
  }, guard((run, d, a) => T.pendingActions(run, d, a)));

  server.registerTool('pulse_metrics', {
    title: 'Adoption, signal and impact metrics',
    description: 'GTM Pulse metrics: north star (recommendation to qualified signal), seller adoption funnel and rates, signal mix vs the holdout, classifier quality, and impact with AI-assisted / influenced / attributable labels and worked-out ROI.',
    inputSchema: { section: z.enum(['summary', 'adoption', 'signals', 'impact']).optional().describe('Default summary') },
    annotations: RO,
  }, guard((run, d, a) => T.metrics(run, a)));

  server.registerTool('feedback_loop', {
    title: 'Feedback Loop proposals',
    description: 'What GTM Pulse has learned and wants to change: proposed weight changes for Account Focus, Buying Group Intelligence and SalesLore with the evidence behind each (rates vs baseline, buyer quotes, seller override reasons), canary results with keep or roll-back verdicts, and what was not proposed and why. Use for "what should we change?", "why is this persona being promoted?" or "did the last change work?".',
    inputSchema: { product: z.enum(['account_focus', 'bgi', 'saleslore', 'gtm_orbit']).optional().describe('Only one product') },
    annotations: RO,
  }, guard((run, d, a) => T.feedbackLoop(run, d, a)));

  const transport = new StdioServerTransport();
  await server.connect(transport);
  const stop = async () => { await source.close().catch(() => {}); process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
main().catch((e) => { console.error('[gtm-pulse-mcp] ' + e.message); process.exit(1); });
