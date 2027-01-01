/** Stands in for OpenAI. It picks the actions a test wrote down for a question, and otherwise repeats what it was told. */
export type Script = Record<string, { action: string; input: object }[]>;
interface Message { role: string; content: string | null; tool_calls?: unknown }

export function assistantFor(script: Script) {
  const sent: Message[][] = [];
  const failed = new Set<string>();
  const complete = async ({ messages }: { messages: Message[] }) => {
    sent.push(structuredClone(messages));
    const last = messages[messages.length - 1];
    if (last.role === 'tool') return { role: 'assistant', content: `Halo says: ${last.content}` };
    const question = messages.filter((m) => m.role === 'user').pop()!.content!;
    if (question === 'always fail') throw new Error('Out of order');
    if (question === 'fail once' && !failed.has(messages[0].content!)) { failed.add(messages[0].content!); throw new Error('Out of order'); }
    const actions = script[question];
    if (!actions) return { role: 'assistant', content: `You said: ${question}` };
    return { role: 'assistant', content: null, tool_calls: actions.map(({ action, input }, i) => ({ id: `${sent.length}-${i}`, type: 'function', function: { name: action, arguments: JSON.stringify(input) } })) };
  };
  return { complete, sent };
}
