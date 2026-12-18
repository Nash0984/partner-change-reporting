import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { videos } from './beats.mjs';

const appRoot = new URL('../../artifacts/partner-change-reporting/', import.meta.url);

// The app is one React bundle: every route renders from the same authored pages and source files, so each route is
// checked against all of them together. The routes are the two HTML entry points and every <Route path> in App.tsx.
function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
    if (entry.isDirectory()) return sourceFiles(url);
    return /\.(?:tsx?|html)$/.test(entry.name) ? [url] : [];
  });
}

function readPageSources() {
  const files = [new URL('index.html', appRoot), new URL('consent.html', appRoot), ...sourceFiles(new URL('src/', appRoot))];
  const source = files.map((file) => readFileSync(file, 'utf8')).join('\n');
  const routes = ['/', '/consent.html', ...[...source.matchAll(/<Route\s+path="([^"]+)"/g)].map((match) => match[1])];
  return new Map(routes.map((route) => [route, source]));
}

function pageSourceForChecks(source) {
  return source
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function selectorParts(selector) {
  if (selector.startsWith('text=')) {
    return { text: selector.slice('text='.length).trim() };
  }

  const css = selector.replace(
    /:(?:has-text|text-is)\(\s*(["'])(.*?)\1\s*\)/g,
    '',
  );
  const structure = css.replace(/\[[^[\]]*\]/g, '');
  const ids = [...structure.matchAll(/#([A-Za-z][\w-]*)/g)].map((match) => match[1]);
  const classes = [...structure.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((match) => match[1]);
  const tags = [...structure.matchAll(/(?:^|[\s>+~])([A-Za-z][\w-]*)/g)].map(
    (match) => match[1].toLowerCase(),
  );
  const attributes = [...css.matchAll(/\[\s*([A-Za-z_:][\w:.-]*)(?:\s*=\s*(["'])(.*?)\2)?\s*\]/g)]
    .map((match) => ({ name: match[1], value: match[3] }));

  return { ids, classes, tags, attributes };
}

function hasId(source, id) {
  const escaped = escapeRegExp(id);
  return new RegExp(`\\bid\\s*=\\s*(["'])${escaped}\\1|\\bid\\s*:\\s*(["'])${escaped}\\2`).test(source);
}

function classNames(source) {
  const names = new Set();
  const expressions = [
    /\bclass\s*=\s*(["'])(.*?)\1/g,
    /\bclass\s*:\s*(["'])(.*?)\1/g,
    /\bclassName\s*:\s*(["'])(.*?)\1/g,
  ];
  for (const expression of expressions) {
    for (const match of source.matchAll(expression)) {
      for (const name of match[2].split(/\s+/).filter(Boolean)) names.add(name);
    }
  }
  return names;
}

function staticAttributeValues(source, name) {
  const values = [];
  const escaped = escapeRegExp(name);
  const expressions = [
    new RegExp(`\\b${escaped}\\s*=\\s*(["'])(.*?)\\1`, 'g'),
    new RegExp(`(?:\\b|["'])${escaped}["']?\\s*:\\s*(["'])(.*?)\\1`, 'g'),
  ];
  for (const expression of expressions) {
    for (const match of source.matchAll(expression)) {
      const value = match[2];
      const suffix = source.slice(match.index + match[0].length, match.index + match[0].length + 8);
      if (!/[+$]|\b(?:esc|String)\s*\(/.test(value) && !/^\s*\+/.test(suffix)) {
        values.push(value);
      }
    }
  }
  return values;
}

// The fixed start of attribute values built in a template, such as data-testid={`row-user-${user.username}`}.
function templatePrefixes(source, name) {
  const expression = new RegExp(`\\b${escapeRegExp(name)}\\s*=\\s*\\{\\s*\`([^\`$]+)\\$\\{`, 'g');
  return [...source.matchAll(expression)].map((match) => match[1]).filter((prefix) => prefix.length >= 3);
}

function hasVisibleLabel(source, label) {
  const escaped = escapeRegExp(label);
  const textNode = new RegExp(`>\\s*${escaped}\\s*</[A-Za-z][\\w-]*>`);
  const exactString = new RegExp(`(["'])${escaped}\\1`);
  return textNode.test(source) || exactString.test(source);
}

function hasVisibleTextOrTemplate(source, expected) {
  if (source.includes(expected)) return true;

  const words = expected.split(/\s+/);
  for (let count = Math.min(words.length - 1, 6); count >= 3; count -= 1) {
    const prefix = words.slice(0, count).join(' ');
    const start = source.indexOf(prefix);
    if (start < 0) continue;
    const tail = source.slice(start + prefix.length, start + prefix.length + 40);
    if (/^\s*['"]\s*\+\s*[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?/.test(tail)) {
      return true;
    }
  }
  return false;
}

function hasAttribute(source, name) {
  return new RegExp(`(?:\\b|["'])${escapeRegExp(name)}["']?\\s*(?:=|:|(?=[\\s/>]))`).test(source);
}

function hasTag(source, name) {
  const escaped = escapeRegExp(name);
  return new RegExp(`<${escaped}(?:\\s|>)`, 'i').test(source)
    || new RegExp(`\\b(?:h|createElement)\\(\\s*(["'])${escaped}\\1`, 'i').test(source);
}

function captionLabels(text) {
  const labels = new Set();
  const expression = /\b(?:[Ss]elect|[Cc]hoose|[Oo]pen)\s+(?:the\s+)?([A-Z][A-Za-z0-9'’&-]*(?:\s+[A-Za-z0-9'’&-]+){0,5})/g;

  for (const match of text.matchAll(expression)) {
    const label = match[1]
      .split(/\s(?:for|to|with|next|then)\b/i)[0]
      .trim();
    if (label) labels.add(label);
  }

  return [...labels];
}

function selectorFromTarget(target, resolverContext) {
  if (typeof target === 'string') return target;
  if (typeof target !== 'function') return null;
  return target(resolverContext);
}

function literalSelectorsFromCallback(callback) {
  if (typeof callback !== 'function') return [];
  const source = callback.toString();
  const selectors = [];
  const methodCall = /\b(?:v|api)\.(?:click|choose|fill|type)\(\s*(['"])(.*?)\1/g;
  const pageCall = /\b(?:v\.)?page\.(?:waitForSelector|textContent)\(\s*(['"])(.*?)\1/g;

  for (const match of source.matchAll(methodCall)) selectors.push(match[2]);
  for (const match of source.matchAll(pageCall)) selectors.push(match[2]);
  return selectors;
}

function routeFromCallback(callback, currentRoute) {
  if (typeof callback !== 'function') return currentRoute;
  const match = callback.toString().match(/\bgoto\(\s*(['"])(.*?)\1/);
  return match ? match[2] : currentRoute;
}

function checkSelector(selector, route, source) {
  const findings = [];
  if (typeof selector !== 'string' || !selector.trim()) {
    return ['target is not a non-empty selector'];
  }

  if (selector.startsWith('text=')) {
    const text = selector.slice('text='.length).trim();
    if (!hasVisibleTextOrTemplate(source, text)) {
      findings.push(`text target "${text}" is missing from ${route}`);
    }
    return findings;
  }

  const parts = selectorParts(selector);
  for (const id of parts.ids) {
    if (!hasId(source, id)) findings.push(`#${id} is missing from ${route}`);
  }

  const pageClasses = classNames(source);
  for (const name of parts.classes) {
    if (!pageClasses.has(name)) findings.push(`.${name} is missing from ${route}`);
  }

  for (const tag of parts.tags) {
    if (!hasTag(source, tag)) {
      findings.push(`<${tag}> is missing from ${route}`);
    }
  }

  for (const { name, value } of parts.attributes) {
    if (!hasAttribute(source, name)) {
      findings.push(`[${name}] is missing from ${route}`);
      continue;
    }

    if (value === undefined) continue;
    // Shared components take a testId prop and render it as data-testid.
    const values = [...staticAttributeValues(source, name), ...(name === 'data-testid' ? staticAttributeValues(source, 'testId') : [])];
    if (values.length && !values.includes(value) && !templatePrefixes(source, name).some((prefix) => value.startsWith(prefix))) {
      findings.push(`[${name}="${value}"] is missing from ${route}`);
    }
  }

  return findings;
}

export function inspectVideo(name, video, pageSources = readPageSources()) {
  const findings = [];
  const resolverContext = { env: { reportId: 'PREFLIGHT-REPORT-ID' } };
  let route = '/';

  if (video.beforeRecord) {
    route = routeFromCallback(video.beforeRecord, route);
    const beforePage = pageSources.get(route);
    if (!beforePage) {
      findings.push(`${name} beforeRecord: no source page is registered for ${route}`);
    } else {
      const source = pageSourceForChecks(beforePage);
      for (const selector of literalSelectorsFromCallback(video.beforeRecord)) {
        for (const issue of checkSelector(selector, route, source)) {
          findings.push(`${name} beforeRecord: ${issue}`);
        }
      }
    }
  }

  for (const [index, beat] of video.beats.entries()) {
    route = routeFromCallback(beat.pre, route);
    const beatNumber = index + 1;
    const page = pageSources.get(route);

    if (!page) {
      findings.push(`${name} beat ${beatNumber}: no source page is registered for ${route}`);
      continue;
    }

    const source = pageSourceForChecks(page);
    const targets = [
      ['focus', selectorFromTarget(beat.focus, resolverContext)],
      ['after', selectorFromTarget(beat.after, resolverContext)],
      ...literalSelectorsFromCallback(beat.pre).map((selector) => ['pre action', selector]),
      ...literalSelectorsFromCallback(beat.do).map((selector) => ['action', selector]),
    ];

    for (const [kind, selector] of targets) {
      if (!selector) continue;
      for (const issue of checkSelector(selector, route, source)) {
        findings.push(`${name} beat ${beatNumber} ${kind}: ${issue}`);
      }
    }

    for (const label of captionLabels(beat.say)) {
      if (!hasVisibleLabel(source, label)) {
        findings.push(`${name} beat ${beatNumber}: caption label "${label}" is missing from ${route}`);
      }
    }
  }

  return findings;
}

export function inspectWalkthroughs(videoDefinitions = videos, pageSources = readPageSources()) {
  return Object.entries(videoDefinitions).flatMap(([name, video]) =>
    inspectVideo(name, video, pageSources),
  );
}

export function assertVideoTargets(name, video) {
  const findings = inspectVideo(name, video);
  if (findings.length) {
    throw new Error(`Walkthrough preflight failed:\n${findings.map((item) => `- ${item}`).join('\n')}`);
  }
}

function runCli() {
  const findings = inspectWalkthroughs();
  if (findings.length) {
    console.error('Walkthrough preflight failed. Update docs/videos/beats.mjs to match the authored product pages:');
    for (const finding of findings) console.error(`- ${finding}`);
    process.exitCode = 1;
    return;
  }

  const beatCount = Object.values(videos).reduce((count, video) => count + video.beats.length, 0);
  console.log(`Walkthrough preflight passed: ${Object.keys(videos).length} videos and ${beatCount} beats match page source.`);
  console.log('This check reads source files only; it does not open a browser, sign in, or change case data.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runCli();
}
