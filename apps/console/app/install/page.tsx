import type { Metadata } from 'next';
import { CopyButton } from '@/components/client';
import { PageHeader, Panel, ago } from '@/components/ui';
import { db, PROJECT_ID } from '@/lib/db';

export const metadata: Metadata = { title: 'Install' };
export const dynamic = 'force-dynamic';

function Code({ code }: { code: string }) {
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-md bg-[#151a21] p-4 text-[12.5px] leading-relaxed text-[#dfe5ec]">{code}</pre>
      <div className="absolute top-2 right-2">
        <CopyButton text={code} />
      </div>
    </div>
  );
}

const EVENTS: Array<[string, string]> = [
  ['session.start, page.view, page.exit', 'Automatic. Landing page, referrer, viewport, time on page and visit length.'],
  ['click, click.rage, scroll.depth, page.visibility', 'Automatic. Rage clicks are 3+ clicks on one element within 700ms.'],
  ['chat.copy, chat.link_click', 'Automatic inside elements marked data-keel-role="assistant-message".'],
  ['chat.open, chat.close, chat.message_sent, chat.message_shown', 'keel.chat.* from your widget. message_sent carries typing time and deletions.'],
  ['chat.feedback, chat.input_abandoned, chat.handoff_click', 'keel.chat.* for ratings, deleted drafts and “talk to a person”.'],
  ['cart.add, checkout.start, order.placed', 'keel.track() from your product. Used to measure what happens after a reply.'],
  ['message, llm.call, tool.call', 'Server SDK. Transcript, model calls with tokens and latency, tool calls with results.'],
];

export default function Install() {
  const p = db().prepare('SELECT * FROM projects WHERE id = ?').get(PROJECT_ID) as { public_key: string; secret_key: string; name: string };
  const recent = db()
    .prepare('SELECT source, COUNT(*) n, MAX(received_at) last FROM events WHERE received_at > ? GROUP BY source')
    .all(Date.now() - 24 * 3600_000) as Array<{ source: string; n: number; last: number }>;
  const host = process.env.KEEL_PUBLIC_URL || 'http://localhost:4100';

  const browser = `<script
  src="${host}/sdk/keel.js"
  data-key="${p.public_key}"
  defer
></script>`;

  const widget = `// In your chat widget
keel.chat.open({ page: location.pathname });
keel.chat.sent({ conversationId, text, typingMs, edits });
keel.chat.shown({ conversationId, messageId, chars, waitMs });

// Render assistant replies inside this attribute so copies
// and link clicks are captured automatically:
<div data-keel-role="assistant-message"
     data-keel-message={id} data-keel-conversation={conversationId}>

// Business events that show whether an answer worked
keel.track('cart.add', { sku, price });`;

  const server = `import OpenAI from 'openai';
import { Keel } from '@keel/sdk';

const keel = new Keel({ host: '${host}', secretKey: process.env.KEEL_SECRET_KEY });

export async function reply({ sessionId, conversationId, messages }) {
  // Live prompt, or this session's experiment arm
  const prompt = await keel.prompts.resolve('support-agent', { sessionId, fallback: FALLBACK });
  const trace = keel.trace({ sessionId, conversationId, prompt });
  trace.message('user', messages.at(-1).content);

  const openai = trace.wrap(new OpenAI());   // every call traced: tokens, latency, cost
  const res = await openai.responses.create({ model: prompt.model, instructions: prompt.content, input: messages, tools });

  // Tool calls: name, args, result and latency
  const order = await trace.tool('lookup_order', args, () => lookupOrder(args));

  trace.message('assistant', res.output_text);
}`;

  return (
    <>
      <PageHeader title="Install" description={`Two pieces: a script tag for the browser and the SDK on your server. Project: ${p.name}.`} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-5">
          <Panel title="1. Add the snippet to every page">
            <p className="mb-3 text-ink-2">Captures sessions, page views, clicks, scroll depth and exits. Uses the public key, which can only write browser events.</p>
            <Code code={browser} />
          </Panel>
          <Panel title="2. Instrument the chat widget">
            <p className="mb-3 text-ink-2">These calls give Keel the behavior around each reply: how long people type, what they delete, whether they copy, click or leave.</p>
            <Code code={widget} />
          </Panel>
          <Panel title="3. Trace the agent on your server">
            <p className="mb-3 text-ink-2">
              Install <code className="rounded bg-line-2 px-1">@keel/sdk</code>. Prompts are served from Keel so experiments need no deploys. If Keel is unreachable, the fallback prompt is used and events are retried.
            </p>
            <Code code={server} />
          </Panel>
          <Panel title="Events" pad={false}>
            <table className="w-full text-[13px]">
              <tbody className="divide-y divide-line-2">
                {EVENTS.map(([e, d]) => (
                  <tr key={e}>
                    <td className="w-[44%] px-4 py-2.5 align-top font-medium">{e}</td>
                    <td className="px-4 py-2.5 text-ink-2">{d}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        </div>
        <div className="space-y-5">
          <Panel title="Keys">
            <dl className="space-y-3 text-[13px]">
              <div>
                <dt className="text-ink-3">Public key, browser</dt>
                <dd className="mt-1 flex items-center justify-between gap-2 rounded bg-line-2 px-2 py-1.5">
                  <span className="truncate">{p.public_key}</span>
                  <CopyButton text={p.public_key} />
                </dd>
              </div>
              <div>
                <dt className="text-ink-3">Secret key, server only</dt>
                <dd className="mt-1 flex items-center justify-between gap-2 rounded bg-line-2 px-2 py-1.5">
                  <span className="truncate">{p.secret_key.slice(0, 12)}••••••••</span>
                  <CopyButton text={p.secret_key} />
                </dd>
              </div>
            </dl>
          </Panel>
          <Panel title="Receiving events">
            {recent.length === 0 ? (
              <p className="text-ink-2">No events in the last 24 hours.</p>
            ) : (
              <ul className="space-y-2 text-[13px]">
                {recent.map((r) => (
                  <li key={r.source} className="flex justify-between">
                    <span className="inline-flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-good" aria-hidden />
                      {r.source === 'browser' ? 'Browser snippet' : 'Server SDK'}
                    </span>
                    <span className="num text-ink-2">
                      {r.n.toLocaleString()} events, last {ago(r.last)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
