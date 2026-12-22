import fs from 'node:fs';
import path from 'node:path';

const htmlPath = String.raw`C:\Users\Abcom\AppData\Local\Microsoft\Windows\INetCache\IE\DJY7OBIE\Kinetic_Riso__animated_icons[1].html`;
const outputDir = String.raw`C:\Users\Abcom\Desktop\aria1\src\components\animated-icons`;
const html = fs.readFileSync(htmlPath, 'utf8');
const icons = new Map();

const initial = html.match(/const I=\{([\s\S]*?)\n\};/);
if (initial) {
    for (const match of initial[1].matchAll(/\b([A-Za-z][A-Za-z0-9_]*)\s*:\s*'((?:\\.|[^'])*)'/g)) {
        icons.set(match[1], match[2].replace(/\\'/g, "'").replace(/\\\\/g, '\\'));
    }
}

for (const match of html.matchAll(/I\.([A-Za-z][A-Za-z0-9_]*)\s*=\s*'((?:\\.|[^'])*)';/g)) {
    icons.set(match[1], match[2].replace(/\\'/g, "'").replace(/\\\\/g, '\\'));
}

for (const match of html.matchAll(/Object\.assign\(I,\{([\s\S]*?)\}\);/g)) {
    for (const entry of match[1].matchAll(/\b([A-Za-z][A-Za-z0-9_]*)\s*:\s*'((?:\\.|[^'])*)'/g)) {
        icons.set(entry[1], entry[2].replace(/\\'/g, "'").replace(/\\\\/g, '\\'));
    }
}

const groupsMatch = html.match(/const G=(\[[\s\S]*?\]\]);/);
const groupKeys = groupsMatch
    ? [...new Set(JSON.parse(groupsMatch[1]).flatMap((group) => group[2].map((entry) => entry[0])))]
    : [];
const extraIcons = [
    'ChevronDown',
    'ChevronUp',
    'ChevronLeft',
    'Close',
    'Copy',
    'Plus',
    'Printer',
    'ZoomIn',
    'ZoomOut',
    'MousePointerClick',
    'ExternalLink',
    'ShieldAlert',
    'Play',
];

for (const key of groupKeys) {
    if (icons.has(key)) continue;
    const propertyMatch = html.match(new RegExp(`\\b${key}\\s*:\\s*'((?:\\\\.|[^'])*)'`));
    const assignmentMatch = html.match(new RegExp(`I\\.${key}\\s*=\\s*'((?:\\\\.|[^'])*)';`));
    const markup = propertyMatch?.[1] ?? assignmentMatch?.[1];
    if (markup) icons.set(key, markup.replace(/\\'/g, "'").replace(/\\\\/g, '\\'));
}

fs.mkdirSync(outputDir, { recursive: true });

function pascal(name) {
    const words = name.replace(/(^|[^a-zA-Z0-9])([a-zA-Z0-9])/g,
        (_, __, letter) => letter.toUpperCase());
    const capped = words.charAt(0).toUpperCase() + words.slice(1);
    return `${capped.replace(/^[0-9]/, '_$&')}Icon`;
}

for (const [name, markup] of icons) {
    const componentName = pascal(name);
    const source = `import { AnimatedIcon } from './AnimatedIcon';\nimport type { AnimatedIconProps } from './types';\n\nexport interface ${componentName}Props extends AnimatedIconProps {}\n\nexport function ${componentName}(props: ${componentName}Props) {\n    return (\n        <AnimatedIcon\n            {...props}\n            iconName=${JSON.stringify(name)}\n            markup={${JSON.stringify(markup)}}\n        />\n    );\n}\n`;
    fs.writeFileSync(path.join(outputDir, `${componentName}.tsx`), source);
}

const exports = [...icons.keys()].sort().map((name) => {
    const componentName = pascal(name);
    return `export { ${componentName} } from './${componentName}';\nexport type { ${componentName}Props } from './${componentName}';`;
}).join('\n');
const extraExports = extraIcons.map((name) =>
    `export { ${name}Icon } from './${name}Icon';\nexport type { ${name}IconProps } from './${name}Icon';`
).join('\n');
fs.writeFileSync(path.join(outputDir, 'index.ts'), `export { AnimatedIcon } from './AnimatedIcon';\nexport type { AnimatedIconProps, AnimatedIconTheme } from './types';\n${exports}\n${extraExports}\n`);

const styleMatch = html.match(/<style>([\s\S]*?)<\/style>/);
if (!styleMatch) throw new Error('Style block not found');
const iconClasses = new Set(
    [...icons.values()].flatMap((markup) =>
        [...markup.matchAll(/class=["']([^"']+)["']/g)]
            .flatMap((match) => match[1].split(/\s+/))
    )
);
iconClasses.delete('t');
iconClasses.delete('ic');
const sourceCssLines = styleMatch[1].split(/\r?\n/);
const retainedCss = [];
for (let index = 0; index < sourceCssLines.length; index += 1) {
    const line = sourceCssLines[index].trim();
    if (!line) continue;

    if (line.startsWith('@keyframes ')) {
        retainedCss.push(line);
        continue;
    }

    if (line.startsWith('.t:is(')) {
        retainedCss.push(line.replace(/^\.t(?=:)/, '.kinetic-icon'));
        while (index + 1 < sourceCssLines.length) {
            const nestedLine = sourceCssLines[++index].trim();
            if (nestedLine === '}') {
                retainedCss.push(nestedLine);
                break;
            }
            if (nestedLine) retainedCss.push(nestedLine);
        }
        continue;
    }

    const rule = line.match(/^([^{}]+)\{([^{}]*)\}$/);
    if (!rule) continue;
    if (rule[1].includes(':is(')) continue;
    const scopedSelectors = rule[1].split(',').map((selector) => selector.trim());
    const relevant = scopedSelectors.filter((selector) => {
        const classes = [...selector.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((match) => match[1]);
        return classes.length > 0 && classes.every((className) => iconClasses.has(className));
    });
    if (!relevant.length) continue;
    const selectors = relevant.map((selector) => {
        if (selector === '.ic') return '.kinetic-icon';
        return selector.replace(/\.([a-zA-Z][\w-]*)/g, (match, className) =>
            className === 'ic' ? '.kinetic-icon' : `.kinetic-icon .${className}`);
    });
    retainedCss.push(`${selectors.join(',')}{${rule[2]}}`);
}

let css = retainedCss.join('\n');
const keyframeNames = [...css.matchAll(/@keyframes\s+([\w-]+)/g)].map((match) => match[1]);
for (const name of keyframeNames) {
    css = css.replace(new RegExp(`(@keyframes\\s+)${name}\\b`, 'g'), `$1kinetic-${name}`);
}
css = css.replace(/(animation(?:-name)?\s*:\s*)([^;}]+)/g, (declaration, prefix, value) => {
    let renamed = value;
    for (const name of keyframeNames) {
        renamed = renamed.replace(new RegExp(`\\b${name}\\b`, 'g'), `kinetic-${name}`);
    }
    return `${prefix}${renamed}`;
});

const scoped = `/* Generated from Kinetic Riso animated icon demo. */\n.kinetic-icon {\n    display: inline-block;\n    flex-shrink: 0;\n    overflow: visible;\n    color: var(--k1, var(--k, #6C4DFF));\n    shape-rendering: geometricPrecision;\n    transition: color 350ms cubic-bezier(.65, 0, .35, 1);\n    --e: cubic-bezier(.34, 1.56, .64, 1);\n    --s: cubic-bezier(.65, 0, .35, 1);\n}\n.kinetic-icon * {\n    transform-box: fill-box;\n    transform-origin: center;\n}\n.kinetic-icon[data-theme='dark'] {\n    color: var(--k1, #A090FF);\n}\n.kinetic-icon:is(.h, :focus-visible, .on) .kinetic-glyph {\n    animation: kinetic-hover 650ms cubic-bezier(.16, 1, .3, 1);\n}\n@keyframes kinetic-hover {\n    35% { transform: translateY(-1px) scale(1.08); }\n    70% { transform: translateY(0) scale(1.03); }\n}\n@media (prefers-reduced-motion: reduce) {\n    .kinetic-icon * { animation: none !important; transition: none !important; }\n}\n\n${css}\n`;
fs.writeFileSync(path.join(outputDir, 'kinetic-icons.css'), scoped);

const missing = groupKeys.filter((key) => !icons.has(key));

console.log(`Generated ${icons.size} animated icon components in ${outputDir}`);
console.log(`Demo catalog keys: ${groupKeys.length}; missing markup: ${missing.length}`);
if (missing.length) console.log(missing.join(', '));
