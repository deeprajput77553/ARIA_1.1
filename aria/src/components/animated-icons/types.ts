import type { SVGProps } from 'react';

export type AnimatedIconTheme = 'light' | 'dark' | 'system';

export interface AnimatedIconProps extends Omit<SVGProps<SVGSVGElement>, 'color' | 'width' | 'height'> {
    size?: number | string;
    strokeWidth?: number;
    theme?: AnimatedIconTheme;
    active?: boolean;
    animate?: boolean;
    primaryColor?: string;
    accentColor?: string;
    motionAccentColor?: string;
    title?: string;
}
