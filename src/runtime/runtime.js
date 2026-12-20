// 드라마투르그 · 컴포넌트 실행 묶음(dist/runtime.js).
// 붙여 넣은 JSX가 처음 화면에 나올 때만 ctx.assets.loadModule로 불러온다. 평소 화면에는 들어가지 않는다.
// 빌드: node scripts/build.js (bun build로 묶음)
import React from 'react';
import { createRoot } from 'react-dom/client';
import { transform } from 'sucrase';
import * as Lucide from 'lucide-react';
import { twind, cssom } from '@twind/core';
import presetTailwind from '@twind/preset-tailwind';

// lucide 아이콘: 대문자로 시작하는 이름만(별칭 포함, 예: AlertTriangle)
const icons = {};
for (const [name, value] of Object.entries(Lucide)) {
  if (/^[A-Z]/.test(name) && value && (typeof value === 'object' || typeof value === 'function')) icons[name] = value;
}

// JSX → 함수. 붙여 넣은 코드의 import·export는 떼고, 쓰는 아이콘만 넘긴다.
export function compile(code, tagName) {
  const src = String(code || '')
    .replace(/^\s*import\s[^;]*;?\s*$/gm, '')
    .replace(/^\s*export\s+default\s+(?=function|class)/gm, '')
    .replace(/^\s*export\s+default\s+[A-Za-z_$][\w$]*\s*;?\s*$/gm, '')
    .replace(/^\s*export\s+(?=(const|let|var|function|class)\b)/gm, '');
  const out = transform(src, { transforms: ['jsx'], jsxRuntime: 'classic', production: true }).code;
  const declared = new Set();
  for (const m of src.matchAll(/\b(?:function|const|let|var|class)\s+([A-Z][\w$]*)/g)) declared.add(m[1]);
  const used = [...new Set([...src.matchAll(/<([A-Z][\w$]*)/g)].map((m) => m[1]))]
    .filter((n) => icons[n] && !declared.has(n));
  const names = ['React', 'sendMessage', 'asset', 'data', ...used];
  // eslint-disable-next-line no-new-func
  const factory = new Function(...names, `${out}\nreturn typeof ${tagName} !== 'undefined' ? ${tagName} : undefined;`);
  return {
    icons: used,
    make: (env) => factory(React, env.sendMessage, env.asset, env.data, ...used.map((n) => icons[n])),
  };
}

// 그림자 영역마다 Tailwind 처리기 하나. 쓰인 클래스만 스타일로 만든다.
export function tailwindFor(shadowRoot) {
  const sheet = cssom(new CSSStyleSheet());
  const tw = twind({ presets: [presetTailwind({ disablePreflight: false })], hash: false }, sheet);
  shadowRoot.adoptedStyleSheets = [...shadowRoot.adoptedStyleSheets, sheet.target];
  // className을 훑어 스타일을 만든다(렌더 뒤 MutationObserver로 다시 훑음).
  const scan = (root) => {
    for (const el of root.querySelectorAll('[class]')) {
      const cls = el.getAttribute('class');
      if (cls) tw(cls);
    }
  };
  return { tw, scan };
}

class Boundary extends React.Component {
  constructor(p) { super(p); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  render() {
    if (this.state.error) return this.props.fallback(this.state.error);
    return this.props.children;
  }
}

// 컴포넌트를 그림자 영역에 그린다. 반환값은 지우는 함수.
export function mount(shadowRoot, { Component, props, onError }) {
  const host = document.createElement('div');
  shadowRoot.append(host);
  const tw = tailwindFor(shadowRoot);
  const root = createRoot(host);
  const fallback = (error) => {
    onError?.(error);
    return React.createElement('div', { style: { padding: '8px 10px', border: '1px solid #d9534f', borderRadius: 8, color: '#d9534f', font: '12px/1.5 system-ui' } },
      `컴포넌트 오류: ${error?.message || error}`);
  };
  root.render(React.createElement(Boundary, { fallback }, React.createElement(Component, props)));
  const observer = new MutationObserver(() => tw.scan(host));
  observer.observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  queueMicrotask(() => tw.scan(host));
  return () => { observer.disconnect(); root.unmount(); host.remove(); };
}

export { React };
