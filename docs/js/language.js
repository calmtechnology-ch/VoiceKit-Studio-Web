import { english } from './english.js';
import { createDefaultConfig } from './configuration.js';

const key = 'voicekit.studio.locale';
const defaults = createDefaultConfig();
const englishPrompt = 'Your name is Oscar. You are a friendly personal assistant. Reply in English, using simple, short sentences. Limit replies to three sentences. Ask for clarification if the question is ambiguous.';
const englishRole = 'English-speaking personal assistant';
const fold = s => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();
const standardPrompt = fold(defaults.systemPrompt);

export function readLocale() {
  try {
    const value = localStorage.getItem(key);
    if (['fr-CH', 'fr-FR', 'en-US', 'en-GB'].includes(value)) return value;
  } catch { /* Storage may be disabled. */ }
  return null;
}

// Only update the stock Oscar text. Never rewrite a custom prompt or profile.
export function alignAssistant(config, locale) {
  if (!locale) return;
  config.language = locale;
  const en = locale.startsWith('en');
  if (en && config.role === defaults.role) config.role = englishRole;
  if (!en && config.role === englishRole) config.role = defaults.role;
  if (en && fold(config.systemPrompt || '') === standardPrompt) config.systemPrompt = englishPrompt;
  if (!en && config.systemPrompt === englishPrompt) config.systemPrompt = defaults.systemPrompt;
}

const patterns = Object.entries(english)
  .filter(([source]) => source.includes('@'))
  .sort(([a], [b]) => b.length - a.length)
  .map(([source, target]) => [source.split('@'), target]);

export function translate(value) {
  if (Object.hasOwn(english, value)) return english[value];
  const trimmed = value.trim();
  if (trimmed && trimmed !== value && Object.hasOwn(english, trimmed)) {
    return value.replace(trimmed, () => english[trimmed]);
  }
  for (const sep of [' : ', ' · ', '✓ ', '▸ ', '○ ']) {
    const index = value.indexOf(sep);
    if (index === -1) continue;
    const a = value.slice(0, index), b = value.slice(index + sep.length);
    if (Object.hasOwn(english, a) || (!a || a === 'CoreS3') && Object.hasOwn(english, b)) {
      const right = a === "Nom de l'assistant" ? b
        : b === 'Ouvert' ? 'Open' : Object.hasOwn(english, b) ? english[b] : b;
      return (Object.hasOwn(english, a) ? english[a] : a) + (sep === ' : ' ? ': ' : sep) + right;
    }
  }
  // Match literal delimiters, never evaluate device data as code or markup.
  for (const [parts, target] of patterns) {
    if (!value.startsWith(parts[0]) || !value.endsWith(parts.at(-1))) continue;
    let cursor = parts[0].length;
    const args = [];
    for (let i = 1; i < parts.length; i++) {
      const end = i === parts.length - 1 ? value.length - parts[i].length : value.indexOf(parts[i], cursor);
      if (end <= cursor) break;
      args.push(value.slice(cursor, end));
      cursor = end + parts[i].length;
    }
    if (args.length === parts.length - 1) return target.replaceAll('@', () => args.shift());
  }
  return value;
}

// The existing views update individual nodes during serial events. Keep originals
// by node so switching languages never rebuilds a form or interrupts Web Serial.
export function installLanguageSwitch(initial, onSelect) {
  const group = document.querySelector('#studio-language');
  const buttons = group.querySelectorAll('button');
  const attributes = ['aria-label', 'title', 'placeholder'];
  const originals = new WeakMap();
  const skip = 'textarea,script,style,pre,.vk-wifi-ssid,#device-wifi-ssid-btn,#device-profile-select-btn,.vk-readonly,[data-field="assistantName"],.vk-adv-profile-meta,.vk-sync-long-text,[translate="no"]';
  let lang;
  function update(node, attr) {
    const current = attr ? node.getAttribute(attr) : node.data;
    if (current == null || !current.trim()) return;
    const previous = originals.get(node)?.[attr];
    const source = previous?.output === current ? previous.source : current;
    const output = lang === 'en' ? translate(source) : source;
    if (output === current) return;
    if (!originals.has(node)) originals.set(node, {});
    originals.get(node)[attr] = { source, output };
    if (attr) node.setAttribute(attr, output);
    else node.data = output;
  }
  function visit(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!node.parentElement?.closest(skip)) update(node, '');
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      for (const name of attributes) if (node.hasAttribute(name)) update(node, name);
      for (const child of node.childNodes) visit(child);
    }
  }
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'attributes') update(record.target, record.attributeName);
      else if (record.type === 'characterData') visit(record.target);
      else for (const node of record.addedNodes) visit(node);
    }
    observer.takeRecords();
  });
  function set(locale, persist = true) {
    lang = locale.slice(0, 2);
    if (persist) {
      try { localStorage.setItem(key, locale); } catch { /* session only */ }
    }
    document.documentElement.lang = lang;
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.lang === lang));
    observer.disconnect();
    visit(document.body);
    if (lang === 'en') observer.observe(document.body, {
      subtree: true, childList: true, characterData: true, attributeFilter: attributes,
    });
  }
  for (const button of buttons) button.addEventListener('click', () => onSelect(button.lang));
  set(initial || 'fr-CH', false);
  return set;
}
