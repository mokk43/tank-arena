import { SCRIPTED_PILOTS, SIDE_NAMES, STRATEGIES } from '/rules.js';

const $ = (selector, root = document) => root.querySelector(selector);
const all = (selector, root = document) => [...root.querySelectorAll(selector)];
let presets;

export async function initialPilots() {
  presets = await (await fetch('/api/pilots')).json();
  return SCRIPTED_PILOTS.map(({ id }, slot) => presets[slot] ?? { script: id });
}

export function nameOf(pilot) {
  const name = pilot.script ? SCRIPTED_PILOTS.find(({ id }) => id === pilot.script).name : pilot.model;
  return pilot.strategy ? name + ' · ' + STRATEGIES[pilot.strategy] : name;
}

export function configurePilots(pilots, save) {
  const slots = $('#slots');
  slots.replaceChildren();
  pilots.forEach((pilot, i) => {
    slots.append($('#slot').content.cloneNode(true));
    const field = slots.lastElementChild;
    $('legend', field).textContent = 'Pilot 0' + (i + 1) + ' · ' + SIDE_NAMES[i];
    const type = $('.type', field);
    for (const { id, name } of SCRIPTED_PILOTS)
      type.add(new Option(name + ' · Scripted', id), type.length - 1);
    presets.forEach((p, index) => {
      if (p) type.add(new Option(p.model + ' · Server', String(index)));
    });
    type.value = pilot.preset ?? pilot.script ?? 'llm';
    const strategy = $('.strategy', field);
    for (const [id, label] of Object.entries(STRATEGIES)) strategy.add(new Option(label, id));
    strategy.value = pilot.strategy ?? '';
    $('.temperature', field).value = pilot.temperature ?? '';
    if (type.value === 'llm') {
      $('.url', field).value = pilot.baseURL;
      $('.model', field).value = pilot.model;
      $('.key', field).value = pilot.apiKey;
      $('.no-thinking', field).checked = pilot.noThinking;
    }
    type.onchange = () => {
      const hide = type.value !== 'llm';
      $('.endpoint', field).hidden = hide;
      for (const input of all('.endpoint input', field)) input.disabled = hide;
      // Server models take a temperature too. Scripts have none.
      const scripted = SCRIPTED_PILOTS.some(({ id }) => id === type.value);
      $('.sampling', field).hidden = $('.temperature', field).disabled = scripted;
    };
    type.onchange();
  });

  $('#settings').onsubmit = (e) => {
    e.preventDefault();
    const selected = all('#slots fieldset').map((field) => {
      const type = $('.type', field).value;
      const strategy = $('.strategy', field).value || undefined;
      const entered = $('.temperature', field).value;
      const temperature = entered === '' ? undefined : Number(entered);
      if (presets[Number(type)]) return { ...presets[Number(type)], strategy, temperature };
      return type === 'llm'
        ? {
            model: $('.model', field).value.trim(),
            strategy,
            temperature,
            baseURL: $('.url', field).value.trim(),
            apiKey: $('.key', field).value.trim(),
            noThinking: $('.no-thinking', field).checked,
          }
        : { script: type, strategy };
    });
    $('#config').close();
    save(selected);
  };
  $('#config').showModal();
}
