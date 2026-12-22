import { useEffect, useState, type CSSProperties } from 'react';
import type { AnimatedIconProps } from './types';
import './kinetic-icons.css';

export interface KineticIconProps extends AnimatedIconProps {
    markup: string;
    iconName: string;
}

function resolveTheme(theme: AnimatedIconProps['theme']) {
    if (theme === 'light' || theme === 'dark') return theme;
    if (typeof window === 'undefined') return 'light';
    const appTheme = document.documentElement.dataset.theme;
    if (appTheme === 'light' || appTheme === 'dark') return appTheme;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function AnimatedIcon({
    markup,
    iconName,
    size = 24,
    strokeWidth = 1.4,
    theme = 'system',
    active = false,
    animate = false,
    primaryColor,
    accentColor,
    motionAccentColor,
    title,
    className = '',
    style,
    onMouseEnter,
    onMouseLeave,
    onFocus,
    onBlur,
    ...svgProps
}: KineticIconProps) {
    const renderedSize = typeof size === 'number' ? size * 1.15 : size;
    const renderedStrokeWidth = Math.max(strokeWidth, 1.8);
    const [resolvedTheme, setResolvedTheme] = useState(() => resolveTheme(theme));
    const [hovered, setHovered] = useState(false);
    const [focused, setFocused] = useState(false);

    useEffect(() => {
        if (theme !== 'system') {
            setResolvedTheme(theme);
            return;
        }

        const media = window.matchMedia('(prefers-color-scheme: dark)');
        const update = () => setResolvedTheme(resolveTheme('system'));
        update();
        media.addEventListener('change', update);
        const observer = new MutationObserver(update);
        observer.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['data-theme'],
        });
        return () => {
            media.removeEventListener('change', update);
            observer.disconnect();
        };
    }, [theme]);

    const isClassTriggered = typeof className === 'string' && /\b(spin|active|is-active)\b/.test(className);
    const classNames = [
        'kinetic-icon',
        animate || active || hovered || focused || isClassTriggered ? 'h' : '',
        active ? 'on' : '',
        className,
    ].filter(Boolean).join(' ');

    const themePrimary = primaryColor ?? 'currentColor';
    const themeAccent = accentColor ?? 'var(--icon-accent, var(--cyan, #00f2fe))';
    const themeMotionAccent = motionAccentColor ?? themeAccent;
    const iconStyle = {
        '--k': themePrimary,
        '--k1': themePrimary,
        '--k2': themeAccent,
        '--aa': themeMotionAccent,
        '--al': themePrimary,
        '--a2': themeMotionAccent,
        '--ac': themePrimary,
        '--sw': renderedStrokeWidth,
        ...style,
    } as CSSProperties;

    return (
        <svg
            {...svgProps}
            className={classNames}
            width={renderedSize}
            height={renderedSize}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={renderedStrokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
            style={iconStyle}
            role={title ? 'img' : svgProps.role}
            aria-label={title}
            aria-hidden={title ? undefined : true}
            data-icon={iconName}
            data-theme={resolvedTheme}
            onMouseEnter={(event) => {
                setHovered(true);
                onMouseEnter?.(event);
            }}
            onMouseLeave={(event) => {
                setHovered(false);
                onMouseLeave?.(event);
            }}
            onFocus={(event) => {
                setFocused(true);
                onFocus?.(event);
            }}
            onBlur={(event) => {
                setFocused(false);
                onBlur?.(event);
            }}
        >
            {title ? <title>{title}</title> : null}
            <g dangerouslySetInnerHTML={{ __html: markup }} />
        </svg>
    );
}
