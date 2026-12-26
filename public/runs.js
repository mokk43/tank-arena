export async function* readEvents(pilots, count, grid, signal) {
  const response = await fetch('/api/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pilots, count, grid }),
    signal,
  });
  if (!response.ok) throw Error(await response.text());
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    const lines = (pending + value).split('\n');
    pending = lines.pop();
    for (const line of lines) yield JSON.parse(line);
  }
  if (pending.trim()) yield JSON.parse(pending);
}

export function download(pilots, data, filename) {
  const labels = pilots.map(({ script, model, noThinking, strategy, temperature }) =>
    script
      ? { script, strategy }
      : { model, noThinking, strategy, temperature: temperature ?? 'provider default' },
  );
  const blob = new Blob([JSON.stringify({ pilots: labels, ...data })], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
