// Slack bot (Bolt, Socket Mode: no public URL needed).
//   /pulse            inbox: signals waiting on you, with Approve / Edit / Dismiss
//   /pulse digest     north star, adoption, signal mix, attribution
//   /pulse loop       Feedback Loop proposals and canary reviews (owner-only buttons)
//   /pulse <account>  one account's signal card
//   /pulse help
// Owner-only: a Slack user can act only if PULSE_SLACK_OWNERS maps them to the item's seller.
const { App } = require('@slack/bolt');
const B = require('./slack-blocks');

async function startSlack(store, cfg) {
  const app = new App({ token: cfg.slack.bot, appToken: cfg.slack.app, socketMode: true, logLevel: 'error' });
  const owners = cfg.slack.owners;

  app.command('/pulse', async ({ command, ack, respond }) => {
    await ack();
    const text = (command.text || '').trim();
    const s = await store.state();
    const me = owners[command.user_id] || null;
    if (!text || text === 'inbox') return respond({ response_type: 'ephemeral', ...B.inbox(s, me) });
    if (text === 'digest') return respond({ response_type: 'ephemeral', ...B.digest(s) });
    if (text === 'loop') return respond({ response_type: 'ephemeral', ...B.loop(s, me) });
    if (text === 'help') return respond({ response_type: 'ephemeral', text: B.HELP });
    const hit = B.findByAccount(s, text);
    if (!hit) return respond({ response_type: 'ephemeral', text: `No signal found for “${text}”. Try /pulse for your inbox.` });
    return respond({ response_type: 'ephemeral', blocks: B.card(s, hit, me), text: `${hit.account}: ${hit.class_name || 'item'}` });
  });

  // Approve directly; Edit and Dismiss open a modal.
  app.action(/^(approve|edit|dismiss)\|/, async ({ action, ack, body, client, respond }) => {
    await ack();
    const [what, itemId, actionId] = action.action_id.split('|');
    const actor = owners[body.user.id];
    if (!actor) return respond({ response_type: 'ephemeral', replace_original: false, text: 'You are not mapped to a seller in PULSE_SLACK_OWNERS, so you cannot decide on actions (docs/SETUP_SLACK.md, step 7).' });
    if (what === 'approve') {
      const out = await store.decide({ item_id: itemId, action_id: actionId, decision: 'approved', actor_id: actor, now: new Date().toISOString() });
      return respond({ response_type: 'ephemeral', replace_original: false, text: B.result(out) });
    }
    const s = await store.state();
    const label = B.actionLabel(s, itemId, actionId) || '';
    await client.views.open({ trigger_id: body.trigger_id, view: what === 'edit' ? B.editModal(itemId, actionId, label) : B.dismissModal(itemId, actionId, label) });
  });

  app.view(/^(edit|dismiss)_modal$/, async ({ ack, view, body, client }) => {
    const { itemId, actionId } = JSON.parse(view.private_metadata);
    const actor = owners[body.user.id];
    const vals = view.state.values;
    const req = { item_id: itemId, action_id: actionId, actor_id: actor, now: new Date().toISOString() };
    if (view.callback_id === 'edit_modal') { req.decision = 'edited'; req.edited_label = vals.label.value.value; }
    else { req.decision = 'dismissed'; req.reason = vals.reason.value.selected_option && vals.reason.value.selected_option.value; }
    const out = actor ? await store.decide(req) : { error: 'You are not mapped to a seller in PULSE_SLACK_OWNERS.' };
    if (out.error) return ack({ response_action: 'errors', errors: { [req.decision === 'edited' ? 'label' : 'reason']: out.error } });
    await ack();
    await client.chat.postMessage({ channel: body.user.id, text: B.result(out) }).catch(() => {});
  });

  await app.start();
  return app;
}

module.exports = { startSlack };
