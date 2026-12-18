// Prints N fake workflows as JSON for `n8n import:workflow`. Names are made up; nothing here is real.
// About a third start on a Schedule, a fifth call an earlier one, every tenth names an error workflow.
//   node dev/seed-workflows.mjs 300 > dev/.seed.json
//   node dev/seed-workflows.mjs 800 9    (9 of every 10 archived)
const n = Number(process.argv[2] ?? 300);
const archivedOf10 = Number(process.argv[3] ?? 0);
const words = ['alpha', 'bravo', 'delta', 'echo', 'fox', 'kilo', 'lima', 'nova', 'orbit', 'pixel', 'quartz', 'river'];
let seed = 7;
const rnd = (k) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % k);
const id = (i) => `perf${String(i).padStart(12, '0')}`;

const out = [];
for (let i = 0; i < n; i++) {
  const kind = i % 3 === 0 ? 'schedule' : 'manual';
  const trigger =
    kind === 'schedule'
      ? { id: `t${i}`, name: 'Schedule', type: 'n8n-nodes-base.scheduleTrigger', typeVersion: 1.2, position: [0, 0],
          parameters: { rule: { interval: [{ field: 'cronExpression', expression: `${rnd(60)} ${rnd(24)} * * ${rnd(7)}` }] } } }
      : { id: `t${i}`, name: 'Start', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0], parameters: {} };
  const nodes = [trigger];
  const connections = {};
  let prev = trigger.name;
  for (let k = 0; k < 4 + rnd(8); k++) {
    const name = `Set ${k}`;
    nodes.push({ id: `s${i}-${k}`, name, type: 'n8n-nodes-base.set', typeVersion: 3.4, position: [220 * (k + 1), 0],
      parameters: { assignments: { assignments: [{ id: `a${k}`, name: `field_${k}`, value: words[rnd(words.length)], type: 'string' }] } } });
    connections[prev] = { main: [[{ node: name, type: 'main', index: 0 }]] };
    prev = name;
  }
  if (i > 0 && i % 5 === 0) {
    const name = 'Call child';
    nodes.push({ id: `c${i}`, name, type: 'n8n-nodes-base.executeWorkflow', typeVersion: 1.2, position: [2400, 0],
      parameters: { source: 'database', workflowId: { __rl: true, value: id(rnd(i)), mode: 'id' }, options: {} } });
    connections[prev] = { main: [[{ node: name, type: 'main', index: 0 }]] };
  }
  out.push({
    id: id(i),
    name: `perf ${words[i % words.length]} ${words[rnd(words.length)]} ${i}`,
    active: false,
    isArchived: i % 10 >= 10 - archivedOf10, // production in Dec 2026: 768 workflows, about 9 of 10 archived
    nodes,
    connections,
    settings: { executionOrder: 'v1', ...(i % 10 === 0 && i > 0 ? { errorWorkflow: id(0) } : {}) },
    tags: [],
  });
}
process.stdout.write(JSON.stringify(out));
