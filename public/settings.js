import { SCRIPTED_PILOTS, SIDE_NAMES } from '/rules.js';

const $ = (selector, root = document) => root.querySelector(selector);
const all = (selector, root = document) => [...root.querySelectorAll(selector)];
let presets;

export async function initialPilots() {
  presets = await (await fetch('/api/pilots')).json();
  return SCRIPTED_PILOTS.map(({ id }, slot) => presets[slot] ?? { script: id });
}

export function nameOf(pilot) {
  return pilot.script ? SCRIPTED_PILOTS.find(({ id }) => id === pilot.script).name : pilot.model;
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
    if (type.value === 'llm') {
      $('.url', field).value = pilot.baseURL;
      $('.model', field).value = pilot.model;
      $('.key', field).value = pilot.apiKey;
      $('.no-thinking', field).checked = pilot.noThinking;
    }
    type.onchange = () => {
      const hide = type.value !== 'llm';
      $('.endpoint', field).hidden = hide;
      for (const input of all('input', field)) input.disabled = hide;
    };
    type.onchange();
  });

  $('#settings').onsubmit = (e) => {
    e.preventDefault();
    const selected = all('#slots fieldset').map((field) => {
      const type = $('.type', field).value;
      if (presets[Number(type)]) return presets[Number(type)];
      return type === 'llm'
        ? {
            model: $('.model', field).value.trim(),
            baseURL: $('.url', field).value.trim(),
            apiKey: $('.key', field).value.trim(),
            noThinking: $('.no-thinking', field).checked,
          }
        : { script: type };
    });
    $('#config').close();
    save(selected);
  };
  $('#config').showModal();
}
