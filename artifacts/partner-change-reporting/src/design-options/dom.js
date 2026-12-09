// Safe text-only DOM helper — never injects raw HTML strings.

export function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const entry of Object.entries(attrs)) {
      const key = entry[0];
      const val = entry[1];
      if (val === false || val == null) continue;
      if (key === 'text') {
        node.textContent = String(val);
      } else if (key === 'className') {
        node.className = String(val);
      } else if (key === 'dataset' && typeof val === 'object') {
        for (const entry of Object.entries(val)) {
          const dk = entry[0];
          const dv = entry[1];
          if (dv != null) node.dataset[dk] = String(dv);
        }
      } else if (key.startsWith('on') && typeof val === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), val);
      } else if (val === true) {
        node.setAttribute(key, '');
      } else {
        node.setAttribute(key, String(val));
      }
    }
  }
  appendChildren(node, children);
  return node;
}

function appendChildren(parent, items) {
  for (const item of items) {
    if (item == null || item === false) continue;
    if (Array.isArray(item)) {
      appendChildren(parent, item);
    } else if (typeof item === 'string' || typeof item === 'number') {
      parent.appendChild(document.createTextNode(String(item)));
    } else {
      parent.appendChild(item);
    }
  }
}
